import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';

const keepFixture = process.argv.includes('--keep') || Boolean(process.env.XHM_KEEP_FIXTURE);
const origin = process.env.XHM_WEB_ORIGIN ?? 'http://127.0.0.1:5173';
const ids = { projects: [], providers: [], models: [], configs: [] };
const marker = `stream-check-${crypto.randomUUID().slice(0, 8)}`;
const emit = (res, type, fields = {}) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`);
const server = createServer(async (req, res) => {
  let raw = ''; for await (const chunk of req) raw += chunk;
  const request = JSON.parse(raw);
  assert.equal(request.stream, true);
  const mode = JSON.parse(request.input[1].content[0].text).instruction;
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'x-request-id': marker });
  emit(res, 'response.created', { response: { id: `response-${mode}` } });
  const result = { summary: `流式任务验收：${mode}`, operations: [{ type: 'upsert', path: 'index.html', content: `<!doctype html><html><head><title>Stream fixture</title></head><body><h1>${marker}</h1></body></html>` }] };
  const text = JSON.stringify(result);
  let offset = 0;
  const timer = setInterval(() => {
    if (offset < text.length) {
      emit(res, 'response.output_text.delta', { delta: text.slice(offset, offset + 40) }); offset += 40; return;
    }
    clearInterval(timer);
    emit(res, 'response.output_text.done', { text });
    if (mode !== 'interrupt') emit(res, 'response.completed', { response: { id: `response-${mode}`, status: 'completed', model: 'stream-fixture', output_text: text, usage: { input_tokens: 40, output_tokens: 60 } } });
    res.end();
  }, keepFixture ? 2500 : 350);
  res.once('close', () => clearInterval(timer));
});
server.listen(0, '127.0.0.1'); await once(server, 'listening');
async function api(path, method = 'GET', body) {
  const res = await fetch(`${origin}/api/v1${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}
async function create(kind, body) {
  const item = await api(kind === 'projects' ? '/projects' : `/model-settings/${kind}`, 'POST', body); ids[kind].push(item.id); return item;
}
try {
  const provider = await create('providers', { name: marker, host: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'stream-fixture-secret' });
  const model = await create('models', { name: marker, modelId: marker });
  const config = await create('configs', { name: marker, providerId: provider.id, modelCatalogId: model.id });
  const project = await create('projects', { name: marker });
  console.log(JSON.stringify({ projectId: project.id, url: `${origin}/projects/${project.id}` }));
  for (const mode of ['success', 'interrupt', 'cancel']) {
    const before = await api(`/projects/${project.id}`);
    const created = await api(`/projects/${project.id}/design-tasks`, 'POST', { modelConfigId: config.id, baseRevisionId: before.currentRevisionId, scope: { type: 'PROJECT' }, instruction: mode });
    const response = await fetch(`${origin}/api/v1/design-tasks/${created.taskId}/events`);
    const streamPromise = response.text();
    let snapshot; let intermediate = false; let cancelled = false;
    for (let i = 0; i < 600; i++) {
      snapshot = await api(`/design-tasks/${created.taskId}`);
      if (snapshot.status === 'RUNNING' && snapshot.streamEvents.some(x => x.receivedBytes > 0)) {
        intermediate = true;
        assert.equal((await api(`/projects/${project.id}`)).currentRevisionId, before.currentRevisionId);
        if (mode === 'cancel' && !cancelled) { await api(`/design-tasks/${created.taskId}/cancel`, 'POST'); cancelled = true; }
      }
      if (['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(snapshot.status)) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(intermediate, 'must see upstream activity before completion');
    assert.equal(snapshot.status, mode === 'success' ? 'SUCCEEDED' : mode === 'cancel' ? 'CANCELLED' : 'FAILED');
    const sse = await streamPromise;
    assert.match(sse, /task.model-stream/);
    assert.match(sse, /task.heartbeat/);
    assert.ok(!sse.includes('<h1>') && !sse.includes('stream-fixture-secret'));
    const after = await api(`/projects/${project.id}`);
    if (mode === 'success') assert.notEqual(after.currentRevisionId, before.currentRevisionId);
    else assert.equal(after.currentRevisionId, before.currentRevisionId);
    if (mode === 'interrupt') assert.equal(snapshot.errorCode, 'MODEL_RESPONSE_INTERRUPTED');
    const replay = await fetch(`${origin}/api/v1/design-tasks/${created.taskId}/events?after=0`);
    assert.match(await replay.text(), /task.model-stream/);
    console.log(`${mode}: passed; ${snapshot.streamEvents.length} persisted summaries`);
  }
  if (keepFixture) {
    console.log('Fixture ready for browser inspection; press Enter to clean up.');
    await new Promise(resolve => { process.stdin.once('data', resolve); process.once('SIGINT', resolve); process.once('SIGTERM', resolve); });
  }
} finally {
  for (const kind of ['projects', 'configs', 'models', 'providers']) for (const id of ids[kind]) {
    await api(kind === 'projects' ? `/projects/${id}` : `/model-settings/${kind}/${id}`, 'DELETE').catch(error => console.error(error.message));
  }
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
}
