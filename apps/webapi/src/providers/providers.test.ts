import { describe, expect, it, vi } from 'vitest';
import { changeValidator } from '../services/changeValidator.js';
import { MockProvider } from './MockProvider.js';
import { OpenAIProvider } from './OpenAIProvider.js';
import { ProviderError, type ProviderRequest, type ProviderResponseCapture } from './types.js';

function request(overrides: Partial<ProviderRequest> = {}): ProviderRequest {
  return {
    instruction: '把标题改得更安静',
    scope: { type: 'PAGE', targetPath: 'index.html' },
    files: [{
      path: 'index.html',
      content: '<!doctype html><html><head><title>旧标题</title></head><body><h1>首页</h1></body></html>',
      hash: 'a'.repeat(64),
    }],
    projectFileManifest: [{ path: 'index.html', byteSize: 90 }],
    recentMessages: [],
    signal: new AbortController().signal,
    ...overrides,
  };
}

describe('MockProvider', () => {
  it('returns a deterministic full-file change without writing storage', async () => {
    const provider = new MockProvider('mock-test', 0);
    const result = await provider.generateFileChanges(request());
    expect(result.operations).toHaveLength(1);
    expect(result.operations[0]).toMatchObject({ type: 'upsert', path: 'index.html' });
    expect(result.operations[0]?.type === 'upsert' && result.operations[0].content).toContain('把标题改得更安静');
  });

  it('honors cancellation', async () => {
    const controller = new AbortController();
    const provider = new MockProvider('mock-test', 100);
    const pending = provider.generateFileChanges(request({ signal: controller.signal }));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('OpenAIProvider', () => {
  it('passes Responses changes with usage metadata through downstream validation', async () => {
    const fetchImplementation = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.text.format).toMatchObject({ type: 'json_schema', strict: true });
      return new Response(JSON.stringify({
        status: 'completed',
        output: [{
          type: 'message',
          content: [{
            type: 'output_text',
            text: JSON.stringify({
              summary: '更新首页标题',
              operations: [{ type: 'upsert', path: 'index.html', content: '<h1>安静</h1>' }],
            }),
          }],
        }],
        usage: { input_tokens: 50, output_tokens: 20 },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
    const provider = new OpenAIProvider('model-test', 'secret', 'https://example.test/v1/', 5_000, 2_000, fetchImplementation);
    const result = await provider.generateFileChanges(request());
    expect(result.summary).toBe('更新首页标题');
    expect(result.usage).toEqual({ inputTokens: 50, outputTokens: 20 });
    expect(changeValidator.validate(result, {
      scope: { type: 'PAGE', targetPath: 'index.html' },
      files: [],
      projectFileManifest: [],
      recentMessages: [],
      allowedPaths: new Set(['index.html']),
    })).toEqual({
      summary: '更新首页标题',
      operations: [{ type: 'upsert', path: 'index.html', content: '<h1>安静</h1>' }],
    });
    expect(fetchImplementation).toHaveBeenCalledOnce();
  });

  it('normalizes rate limits without exposing an upstream body', async () => {
    const fetchImplementation = vi.fn(async () => new Response('sensitive upstream body', { status: 429 })) as typeof fetch;
    const provider = new OpenAIProvider('model-test', 'secret', 'https://example.test/v1', 5_000, 2_000, fetchImplementation);
    await expect(provider.generateFileChanges(request())).rejects.toEqual(
      expect.objectContaining<Partial<ProviderError>>({ code: 'RATE_LIMITED', status: 429, retryable: true }),
    );
  });

  it('fails closed when no server-side key is configured', async () => {
    const provider = new OpenAIProvider('model-test', undefined, 'https://example.test/v1', 5_000, 2_000);
    await expect(provider.generateFileChanges(request())).rejects.toEqual(
      expect.objectContaining<Partial<ProviderError>>({ code: 'MODEL_PROVIDER_UNAVAILABLE' }),
    );
  });

  it.each([
    { body: '{invalid upstream JSON', status: 200, code: 'MODEL_OUTPUT_INVALID' },
    { body: '<html>upstream failed</html>', status: 502, code: 'MODEL_PROVIDER_ERROR' },
    { body: JSON.stringify({ status: 'incomplete', output: [] }), status: 200, code: 'MODEL_OUTPUT_INVALID' },
    { body: JSON.stringify({ output_text: '{"summary":"no changes","operations":[]}' }), status: 200, code: 'MODEL_OUTPUT_INVALID' },
  ])('archives the original response before rejecting $code / HTTP $status', async ({ body, status, code }) => {
    const onResponse = vi.fn(async () => undefined);
    const provider = new OpenAIProvider('model-test', 'fixture-api-key', 'https://example.test/v1', 5_000, 2_000,
      vi.fn(async () => new Response(body, { status, headers: { 'Content-Type': 'text/plain' } })) as typeof fetch);
    await expect(provider.generateFileChanges(request({ onResponse }))).rejects.toMatchObject({ code });
    expect(onResponse).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ body, httpStatus: status, contentType: 'text/plain', complete: true, truncated: false, redacted: false }));
  });

  it('awaits successful response persistence and excludes credentials from diagnostic text', async () => {
    const apiKey = 'secret-key-for-diagnostics';
    const body = JSON.stringify({ status: 'completed', output_text: JSON.stringify({ summary: '已完成', operations: [{ type: 'upsert', path: 'index.html', content: '<h1>内容</h1>' }] }), ignored: apiKey });
    let captured = false;
    const onResponse = vi.fn(async (capture: ProviderResponseCapture) => {
      await Promise.resolve();
      expect(capture.body).not.toContain(apiKey);
      expect(capture.redacted).toBe(true);
      captured = true;
    });
    const provider = new OpenAIProvider('model-test', apiKey, 'https://example.test/v1', 5_000, 2_000,
      vi.fn(async () => new Response(body)) as typeof fetch);
    expect((await provider.generateFileChanges(request({ onResponse }))).summary).toBe('已完成');
    expect(captured).toBe(true);
  });

  it('preserves a marked UTF-8-safe prefix on size overflow instead of attempting a partial commit', async () => {
    const onResponse = vi.fn(async () => undefined);
    const provider = new OpenAIProvider('model-test', 'fixture-api-key', 'https://example.test/v1', 5_000, 2_000,
      vi.fn(async () => new Response('你好世界'.repeat(100))) as typeof fetch, 7);
    await expect(provider.generateFileChanges(request({ onResponse }))).rejects.toMatchObject({ code: 'MODEL_RESPONSE_TOO_LARGE' });
    expect(onResponse).toHaveBeenCalledWith(expect.objectContaining({ body: '你好', complete: false, truncated: true }));
  });

  it('preserves received text when the connection fails after response headers', async () => {
    let step = 0;
    const stream = new ReadableStream<Uint8Array>({ pull(controller) {
      if (step++ === 0) controller.enqueue(new TextEncoder().encode('partial response'));
      else controller.error(new Error('connection lost'));
    } });
    const onResponse = vi.fn(async () => undefined);
    const provider = new OpenAIProvider('model-test', 'fixture-api-key', 'https://example.test/v1', 5_000, 2_000,
      vi.fn(async () => new Response(stream)) as typeof fetch);
    await expect(provider.generateFileChanges(request({ onResponse }))).rejects.toMatchObject({ code: 'MODEL_RESPONSE_INTERRUPTED' });
    expect(onResponse).toHaveBeenCalledWith(expect.objectContaining({ body: 'partial response', complete: false, truncated: false }));
  });

  it('keeps the timeout active while reading the response body and archives the received prefix', async () => {
    const onResponse = vi.fn(async () => undefined);
    const provider = new OpenAIProvider('model-test', 'fixture-api-key', 'https://example.test/v1', 20, 2_000,
      vi.fn(async (_url: string | URL | Request, init?: RequestInit) => new Response(new ReadableStream<Uint8Array>({ start(controller) {
        controller.enqueue(new TextEncoder().encode('before timeout'));
        init?.signal?.addEventListener('abort', () => controller.error(new DOMException('Timeout', 'AbortError')), { once: true });
      } }))) as typeof fetch);
    await expect(provider.generateFileChanges(request({ onResponse }))).rejects.toMatchObject({ code: 'MODEL_TIMEOUT' });
    expect(onResponse).toHaveBeenCalledWith(expect.objectContaining({ body: 'before timeout', complete: false }));
  });
});
