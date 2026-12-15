import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { unlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const requireApi = createRequire(new URL('../apps/webapi/package.json', import.meta.url));
const { default: dotenv } = await import(requireApi.resolve('dotenv'));
dotenv.config({ path: new URL('../.env', import.meta.url).pathname });
const { createConnection } = await import(requireApi.resolve('mysql2/promise'));
const webOrigin = (process.env.XHM_WEB_ORIGIN ?? 'http://127.0.0.1:5173').replace(/\/$/, '');
const storageRoot = process.env.XHM_API_STORAGE_ROOT ?? resolve(new URL('../apps/webapi/', import.meta.url).pathname, process.env.BLOB_STORAGE_ROOT ?? './data');
const marker = `audit-${crypto.randomUUID()}`;
const key = `fixture-api-key-${crypto.randomUUID()}`;
const ids = { projects: [], providers: [], models: [], configs: [] };
const projectIds = [];
const seen = new Set();
const bodies = new Map();
const fixture = createServer(async (req, res) => {
  let raw = '';
  for await (const part of req) raw += part;
  const request = JSON.parse(raw);
  const testCase = JSON.parse(request.input[1].content[0].text).instruction;
  seen.add(testCase);
  if (testCase === 'network') { res.destroy(); return; }
  if (testCase === 'cancel') return; // The client cancellation closes this connection.
  const usage = testCase === 'success' ? { input_tokens: 100, output_tokens: 40, total_tokens: 140, input_tokens_details: { cached_tokens: 60, cache_write_tokens: 20 }, output_tokens_details: { reasoning_tokens: 10 } }
    : testCase === 'invalid-schema' ? { input_tokens: 30, output_tokens: 10 }
    : testCase === 'rate-limit' ? { input_tokens: 5, output_tokens: 0, total_tokens: 5 }
    : testCase === 'second-model' ? { input_tokens: 7, output_tokens: 3, total_tokens: 10 } : undefined;
  const body = testCase === 'invalid-json' ? `{invalid ${marker}` : JSON.stringify({
    id: `response-${testCase}`, model: 'returned-model-alias', status: 'completed', usage,
    output_text: testCase === 'invalid-schema' ? '{}' : JSON.stringify({ summary: marker, operations: [{ type: 'upsert', path: 'index.html', content: `<h1>${marker} ${testCase}</h1>` }] }),
    ...(testCase === 'rate-limit' ? { echoedCredential: key } : {}),
  });
  bodies.set(testCase, body.replaceAll(key, '[REDACTED_API_KEY]'));
  res.writeHead(testCase === 'rate-limit' ? 429 : 200, { 'Content-Type': 'application/json', 'x-request-id': `request-${testCase}` });
  res.end(body);
});
fixture.listen(0, '127.0.0.1');
await once(fixture, 'listening');
const db = await createConnection({ host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT ?? 3306), user: process.env.DATABASE_USER, password: process.env.DATABASE_PASSWORD, database: process.env.DATABASE_NAME });

async function api(path, { method = 'GET', body, status = 200 } = {}) {
  const response = await fetch(`${webOrigin}/api/v1${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15_000) });
  const value = response.status === 204 ? undefined : await response.json();
  assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(value)}`);
  return value;
}
async function create(kind, body) {
  const value = await api(kind === 'projects' ? '/projects' : `/model-settings/${kind}`, { method: 'POST', body, status: 201 });
  ids[kind].push(value.id);
  if (kind === 'projects') projectIds.push(value.id);
  return value;
}
async function remove(kind, id) {
  await api(kind === 'projects' ? `/projects/${id}` : `/model-settings/${kind}/${id}`, { method: 'DELETE', status: 204 });
  ids[kind] = ids[kind].filter(value => value !== id);
}
async function until(check) {
  for (let i = 0; i < 100; i++) { const value = await check(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 100)); }
  throw new Error('Timed out waiting for fixture task');
}
async function run(project, config, instruction, expected) {
  const before = await api(`/projects/${project.id}`);
  const task = await api(`/projects/${project.id}/design-tasks`, { method: 'POST', status: 202, body: { modelConfigId: config.id, baseRevisionId: before.currentRevisionId, instruction, scope: { type: 'PROJECT' } } });
  if (instruction === 'cancel') {
    await until(async () => seen.has('cancel'));
    const running = await api(`/model-settings/calls?conversationId=${task.conversationId}&status=RUNNING`);
    assert.equal(running.items.length, 1);
    await api(`/design-tasks/${task.taskId}/cancel`, { method: 'POST' });
  }
  const completed = await until(async () => { const item = await api(`/design-tasks/${task.taskId}`); return ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(item.status) ? item : null; });
  assert.equal(completed.status, expected, JSON.stringify(completed));
  const listed = await api(`/model-settings/calls?conversationId=${task.conversationId}&pageSize=100`);
  const log = listed.items.find(item => item.taskId === task.taskId);
  assert.ok(log);
  assert.equal(log.status, expected);
  assert.equal(log.providerId, config.providerId);
  assert.equal(log.modelCatalogId, config.modelCatalogId);
  assert.equal(log.projectName, project.name);
  assert.ok(log.durationMs >= 0);
  assert.equal(log.body, undefined);
  if (bodies.has(instruction)) {
    assert.ok(log.responseId);
    const detail = await api(`/model-settings/calls/${log.id}`);
    assert.equal(detail.response.id, log.responseId);
    assert.equal(log.upstreamRequestId, `request-${instruction}`);
    const downloaded = await fetch(`${webOrigin}/api/v1/model-settings/calls/${log.id}/response`);
    assert.equal(downloaded.status, 200);
    assert.match(downloaded.headers.get('content-type'), /text\/plain/);
    assert.match(downloaded.headers.get('content-disposition'), /attachment/);
    assert.equal(downloaded.headers.get('cache-control'), 'no-store');
    assert.equal(await downloaded.text(), bodies.get(instruction));
  } else {
    assert.equal(log.responseId, null);
    await api(`/model-settings/calls/${log.id}/response`, { status: 404 });
  }
  return log;
}

try {
  const provider = await create('providers', { name: marker, host: `http://127.0.0.1:${fixture.address().port}/v1`, apiKey: key });
  const model = await create('models', { name: `${marker}-main`, modelId: `${marker}-main` });
  const config = await create('configs', { name: marker, providerId: provider.id, modelCatalogId: model.id });
  const project = await create('projects', { name: marker });
  const logs = [];
  for (const [name, status] of [['success', 'SUCCEEDED'], ['invalid-schema', 'FAILED'], ['rate-limit', 'FAILED'], ['unknown-usage', 'SUCCEEDED'], ['invalid-json', 'FAILED'], ['network', 'FAILED'], ['cancel', 'CANCELLED']]) logs.push(await run(project, config, name, status));
  assert.equal(logs[0].usage.totalTokens, 140);
  assert.equal(logs[0].usage.cachedInputTokens, 60);
  assert.equal(logs[0].usage.reasoningOutputTokens, 10);
  assert.equal(logs[1].usage.totalTokensSource, 'calculated');
  assert.equal(logs[3].usage.totalTokens, null);
  assert.equal(logs[4].upstreamResponseId, null);
  const [stored] = await db.execute('SELECT total_tokens, input_tokens, output_tokens FROM model_calls WHERE id = ?', [logs[0].id]);
  assert.equal(Number(stored[0].total_tokens), 140);
  const page = await api(`/model-settings/calls?projectId=${project.id}&pageSize=2`);
  const page2 = await api(`/model-settings/calls?projectId=${project.id}&pageSize=2&page=2`);
  assert.equal(page.total, 7);
  assert.equal(page.items.length, 2);
  assert.ok(!page.items.some(item => page2.items.some(other => item.id === other.id)));
  assert.deepEqual(page.summary, { calls: 7, succeededCalls: 2, failedCalls: 4, cancelledCalls: 1, interruptedCalls: 0, runningCalls: 0, legacyCalls: 0, unknownUsageCalls: 4, inputTokens: 135, outputTokens: 50, totalTokens: 185, cachedInputTokens: 60, cacheWriteTokens: 20, reasoningOutputTokens: 10 });
  assert.equal((await api(`/model-settings/calls?projectId=${project.id}&status=FAILED`)).total, 4);
  assert.equal((await api(`/model-settings/calls?projectId=${project.id}&from=2000-01-01T00%3A00%3A00Z&to=2001-01-01T00%3A00%3A00Z`)).total, 0);
  await api('/model-settings/calls?pageSize=1000', { status: 400 });
  await api(`/model-settings/calls/${crypto.randomUUID()}`, { status: 404 });
  const second = await create('models', { name: `${marker}-second`, modelId: `${marker}-second` });
  const secondConfig = await create('configs', { name: `${marker}-second`, providerId: provider.id, modelCatalogId: second.id });
  const otherProject = await create('projects', { name: `${marker}-second` });
  await run(otherProject, secondConfig, 'second-model', 'SUCCEEDED');
  const grouped = await api(`/model-settings/usage?providerId=${provider.id}`);
  assert.equal(grouped.total, 2);
  assert.equal(grouped.summary.totalTokens, 195);
  assert.equal(grouped.items.find(item => item.modelId === model.modelId).totalTokens, 185);
  assert.equal((await api(`/model-settings/usage?providerId=${provider.id}&modelId=${encodeURIComponent(model.modelId)}`)).total, 1);

  // Configuration changes/deletion and project deletion must not erase audit evidence.
  await api(`/model-settings/providers/${provider.id}`, { method: 'PUT', body: { name: `${marker}-renamed`, host: provider.host } });
  assert.equal((await api(`/model-settings/calls/${logs[0].id}`)).providerName, marker);
  for (const id of [...ids.projects]) await remove('projects', id);
  for (const kind of ['configs', 'models', 'providers']) for (const id of [...ids[kind]]) await remove(kind, id);
  assert.equal((await api(`/model-settings/calls?providerId=${provider.id}`)).total, 8);
  assert.ok((await api('/model-settings/audit-options')).providers.some(item => item.id === provider.id));
  const retained = await fetch(`${webOrigin}/api/v1/model-settings/calls/${logs[0].id}/response`);
  assert.equal(retained.status, 200);
  assert.equal(await retained.text(), bodies.get('success'));
  console.log(JSON.stringify({ status: 'passed', checks: ['real MySQL call metadata and token usage', 'reported + calculated totals; unknown is not zero', 'usage on invalid output and HTTP failures', 'network failures and cancellation without response body', 'safe streamed body download', 'date/provider/model/project/session/status filters and pagination', 'per-model aggregation across all matching pages', 'snapshots and downloads survive configuration/project deletion'] }, null, 2));
} finally {
  try {
    for (const kind of ['projects', 'configs', 'models', 'providers']) for (const id of [...ids[kind]]) await remove(kind, id);
    const hashes = new Set();
    for (const projectId of projectIds) {
      const [rows] = await db.execute('SELECT r.body_hash FROM model_responses r JOIN model_calls c ON c.response_id = r.id WHERE c.project_id = ?', [projectId]);
      rows.forEach(row => hashes.add(row.body_hash));
      await db.execute('DELETE r FROM model_responses r JOIN model_calls c ON c.response_id = r.id WHERE c.project_id = ?', [projectId]);
      await db.execute('DELETE FROM model_calls WHERE project_id = ?', [projectId]);
    }
    for (const hash of hashes) {
      const [rows] = await db.execute('SELECT id FROM model_responses WHERE body_hash = ? LIMIT 1', [hash]);
      if (!rows.length) await unlink(join(storageRoot, 'model-responses', hash.slice(0, 2), `${hash}.txt.gz`)).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  } finally { await db.end(); fixture.closeAllConnections(); await new Promise(resolve => fixture.close(resolve)); }
}
