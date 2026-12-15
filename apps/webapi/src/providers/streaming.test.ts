import { createServer, type Server, type RequestListener } from 'node:http';
import { once } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenAIProvider } from './OpenAIProvider.js';
import type { ProviderRequest } from './types.js';

const input: ProviderRequest = { instruction: 'test', scope: { type: 'PROJECT' }, files: [], projectFileManifest: [], recentMessages: [], signal: new AbortController().signal };
const result = { summary: '完成', operations: [{ type: 'upsert', path: 'index.html', content: '<h1>你好</h1>' }] };
const complete = { id: 'r1', status: 'completed', output_text: JSON.stringify(result), usage: { input_tokens: 20, output_tokens: 30 } };
function event(type: string, fields = {}) { return `event: ${type}\r\ndata: ${JSON.stringify({ type, ...fields })}\r\n\r\n`; }
function fixture(text: string) {
  const bytes = new TextEncoder().encode(text);
  let offset = 0;
  return new Response(new ReadableStream<Uint8Array>({ pull(controller) {
    if (offset >= bytes.length) { controller.close(); return; }
    controller.enqueue(bytes.subarray(offset, offset + 3)); offset += 3;
  } }), { headers: { 'Content-Type': 'text/event-stream' } });
}
function provider(text: string, limit = 100_000) {
  return new OpenAIProvider('fixture', 'secret', 'http://fixture/v1', 5000, 2000,
    vi.fn(async (_url, init) => { expect(JSON.parse(String(init?.body)).stream).toBe(true); return fixture(text); }), limit);
}
const servers: Server[] = [];
afterEach(async () => { for (const server of servers.splice(0)) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); } });

async function local(handler: RequestListener) {
  const server = createServer(handler); servers.push(server); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('missing port');
  return `http://127.0.0.1:${address.port}`;
}

describe('streaming model adapter', () => {
  it('handles split UTF-8/CRLF and publishes metadata only, with usage and canonical archive', async () => {
    const onStreamProgress = vi.fn(async () => undefined);
    const onResponse = vi.fn(async () => undefined);
    const text = event('response.created', { response: { id: 'r1' } })
      + event('response.output_text.delta', { delta: JSON.stringify(result) })
      + event('response.completed', { response: complete });
    expect(await provider(text).generateFileChanges({ ...input, onStreamProgress, onResponse })).toMatchObject(result);
    expect(JSON.stringify(onStreamProgress.mock.calls)).not.toContain('<h1>');
    expect(JSON.stringify(onStreamProgress.mock.calls)).not.toContain('你好');
    expect(onStreamProgress).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'completed', eventCount: 3, outputCharacters: JSON.stringify(result).length }));
    expect(onResponse).toHaveBeenCalledWith(expect.objectContaining({ body: JSON.stringify(complete), complete: true, usage: expect.objectContaining({ outputTokens: 30 }) }));
  });

  it('assembles deltas only after an explicit completed response when terminal output is omitted', async () => {
    const text = event('response.output_text.delta', { delta: JSON.stringify(result) }) + event('response.completed', { response: { status: 'completed' } });
    expect(await provider(text).generateFileChanges(input)).toMatchObject(result);
  });

  it.each([
    [event('response.output_text.done', { text: JSON.stringify(result) }), 'MODEL_RESPONSE_INTERRUPTED'],
    ['data: [DONE]\n\n', 'MODEL_RESPONSE_INTERRUPTED'],
    ['data: {broken}\n\n', 'MODEL_STREAM_INVALID'],
    [event('response.completed', { response: { status: 'in_progress' } }), 'MODEL_OUTPUT_INVALID'],
    [event('response.completed', { response: { output_text: JSON.stringify(result) } }), 'MODEL_OUTPUT_INVALID'],
    [event('error', { message: 'secret' }), 'MODEL_PROVIDER_ERROR'],
    [event('response.incomplete', { response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } } }), 'MODEL_OUTPUT_LIMIT'],
  ])('never accepts incomplete streams %#', async (text, code) => {
    const onResponse = vi.fn(async () => undefined);
    await expect(provider(text).generateFileChanges({ ...input, onResponse })).rejects.toMatchObject({ code });
    expect(onResponse).toHaveBeenCalledOnce();
  });

  it('rejects overflow and retains bounded diagnostic data', async () => {
    const onResponse = vi.fn(async () => undefined);
    await expect(provider(event('response.output_text.delta', { delta: 'x'.repeat(1000) }), 90).generateFileChanges({ ...input, onResponse })).rejects.toMatchObject({ code: 'MODEL_RESPONSE_TOO_LARGE' });
    expect(onResponse).toHaveBeenCalledWith(expect.objectContaining({ truncated: true, complete: false }));
  });

  it.each([
    ['UND_ERR_CONNECT_TIMEOUT', 'MODEL_CONNECTION_TIMEOUT'],
    ['UND_ERR_HEADERS_TIMEOUT', 'MODEL_HEADERS_TIMEOUT'],
    ['ECONNRESET', 'MODEL_CONNECTION_FAILED'],
  ])('preserves safe underlying code %s', async (cause, code) => {
    const model = new OpenAIProvider('fixture', 'secret', 'http://fixture', 1000, 2000,
      async () => { throw new TypeError('fetch failed secret', { cause: { code: cause } }); });
    await expect(model.generateFileChanges(input)).rejects.toMatchObject({ code, message: expect.stringContaining(cause) });
  });

  it('enforces real response-header timeout independently of total timeout', async () => {
    const url = await local((_req, _res) => undefined);
    const model = new OpenAIProvider('fixture', 'secret', url, 5000, 2000, undefined, 100_000, { connectMs: 1000, headersMs: 30, idleMs: 1000 });
    await expect(model.generateFileChanges(input)).rejects.toMatchObject({ code: 'MODEL_HEADERS_TIMEOUT' });
  });

  it('enforces real stream idle timeout and archives the received prefix', async () => {
    const url = await local((_req, res) => { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(event('response.created', { response: { id: 'r1' } })); });
    const onResponse = vi.fn(async () => undefined);
    const model = new OpenAIProvider('fixture', 'secret', url, 5000, 2000, undefined, 100_000, { connectMs: 1000, headersMs: 1000, idleMs: 30 });
    await expect(model.generateFileChanges({ ...input, onResponse })).rejects.toMatchObject({ code: 'MODEL_STREAM_IDLE_TIMEOUT' });
    expect(onResponse).toHaveBeenCalledWith(expect.objectContaining({ complete: false, upstreamResponseId: 'r1' }));
  });

  it('honors total timeout even while upstream keeps sending heartbeats', async () => {
    const url = await local((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(': heartbeat\n\n');
      const timer = setInterval(() => res.write(': heartbeat\n\n'), 5); res.once('close', () => clearInterval(timer));
    });
    const model = new OpenAIProvider('fixture', 'secret', url, 50, 2000, undefined, 100_000, { connectMs: 1000, headersMs: 1000, idleMs: 1000 });
    await expect(model.generateFileChanges(input)).rejects.toMatchObject({ code: 'MODEL_TIMEOUT' });
  });

  it('honors cancellation while streaming', async () => {
    const controller = new AbortController();
    const url = await local((_req, res) => { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(': heartbeat\n\n'); });
    const model = new OpenAIProvider('fixture', 'secret', url, 5000, 2000);
    const call = model.generateFileChanges({ ...input, signal: controller.signal,
      onStreamProgress: async progress => { if (progress.phase === 'connected') controller.abort(); } });
    await expect(call).rejects.toMatchObject({ name: 'AbortError' });
  });
});
