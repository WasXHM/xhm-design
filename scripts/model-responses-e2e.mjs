import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFile, unlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { gunzipSync } from 'node:zlib';

const requireApi = createRequire(new URL('../apps/webapi/package.json', import.meta.url));
const { default: dotenv } = await import(requireApi.resolve('dotenv'));
dotenv.config({ path: new URL('../.env', import.meta.url).pathname });
const { createConnection } = await import(requireApi.resolve('mysql2/promise'));
const webOrigin = process.env.XHM_WEB_ORIGIN ?? 'http://127.0.0.1:5173';
const storageRoot = process.env.XHM_API_STORAGE_ROOT ?? resolve(new URL('../apps/webapi/', import.meta.url).pathname, process.env.BLOB_STORAGE_ROOT ?? './data');
const marker = `response-e2e-${crypto.randomUUID()}`;
const fixtureKey = `fixture-secret-${crypto.randomUUID()}`;
const cases = new Map();
const ids = { providers: [], models: [], configs: [], projects: [], tasks: [] };
const hashes = new Set();
const fixture = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const testCase = cases.get(JSON.parse(raw).model);
  assert.ok(testCase);
  res.writeHead(testCase.status, { 'Content-Type': testCase.contentType });
  res.end(testCase.body);
});
fixture.listen(0, '127.0.0.1');
await once(fixture, 'listening');
const db = await createConnection({ host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT ?? 3306), user: process.env.DATABASE_USER, password: process.env.DATABASE_PASSWORD, database: process.env.DATABASE_NAME });

async function api(path, method = 'GET', body, status = 200) {
  const response = await fetch(`${webOrigin}/api/v1${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const text = response.status === 204 ? '' : await response.text();
  let value;
  try { value = text ? JSON.parse(text) : undefined; } catch { throw new Error(`Unexpected non-JSON response from ${webOrigin}${path}: HTTP ${response.status}. Check XHM_WEB_ORIGIN and the Vite port/base path.`); }
  assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(value)}`);
  return value;
}
async function create(kind, body) {
  const item = await api(`/model-settings/${kind}`, 'POST', body, 201);
  ids[kind].push(item.id);
  return item;
}
async function waitForTask(id) {
  for (let i = 0; i < 100; i++) {
    const task = await api(`/design-tasks/${id}`);
    if (['SUCCEEDED', 'FAILED', 'CANCELLED', 'CONFLICT'].includes(task.status)) return task;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Task timeout');
}

try {
  const provider = await create('providers', { name: marker, host: `http://127.0.0.1:${fixture.address().port}/v1`, apiKey: fixtureKey });
  const project = await api('/projects', 'POST', { name: marker }, 201);
  ids.projects.push(project.id);
  const testCases = [
    { name: 'long-success', status: 200, contentType: 'application/json', taskStatus: 'SUCCEEDED', body: JSON.stringify({
      status: 'completed',
      output_text: JSON.stringify({ summary: marker, operations: [{ type: 'upsert', path: 'index.html', content: `<!doctype html><html><body>${marker}</body></html>` }] }),
      diagnostic_text: `${marker}\n${'长文本、换行与 UTF-8 🌈\r\n'.repeat(100_000)}`,
    }) },
    { name: 'invalid-json', status: 200, contentType: 'text/plain', taskStatus: 'FAILED', code: 'MODEL_OUTPUT_INVALID', body: `${marker}\n{invalid JSON\n模型原始返回` },
    { name: 'invalid-schema', status: 200, contentType: 'application/json', taskStatus: 'FAILED', code: 'MODEL_OUTPUT_INVALID', body: JSON.stringify({ marker, output_text: JSON.stringify({ summary: '缺少可执行操作', operations: [] }) }) },
    { name: 'upstream-error', status: 429, contentType: 'application/json', taskStatus: 'FAILED', code: 'RATE_LIMITED', body: JSON.stringify({ marker, error: 'rate limited', echoedCredential: fixtureKey }) },
  ];
  for (const testCase of testCases) {
    const modelId = `${marker}-${testCase.name}`;
    cases.set(modelId, testCase);
    const model = await create('models', { name: testCase.name, modelId });
    const config = await create('configs', { name: testCase.name, providerId: provider.id, modelCatalogId: model.id });
    const before = await api(`/projects/${project.id}`);
    const started = await api(`/projects/${project.id}/design-tasks`, 'POST', { baseRevisionId: before.currentRevisionId, modelConfigId: config.id, instruction: '调试响应存档验证', scope: { type: 'PAGE', targetPath: 'index.html' } }, 202);
    ids.tasks.push(started.taskId);
    const task = await waitForTask(started.taskId);
    assert.equal(task.status, testCase.taskStatus, JSON.stringify(task));
    if (testCase.code) assert.equal(task.errorCode, testCase.code);
    const after = await api(`/projects/${project.id}`);
    if (task.status === 'FAILED') assert.equal(after.currentRevisionId, before.currentRevisionId, 'Failure changed project files');
    const listed = await api(`/design-tasks/${task.id}/model-responses`);
    assert.equal(listed.enabled, true, 'Run API in development mode or set MODEL_DEBUG_CAPTURE=true');
    assert.equal(listed.items.length, 1);
    const record = listed.items[0];
    hashes.add(record.bodyHash);
    assert.equal(record.httpStatus, testCase.status);
    assert.equal(record.complete, true);
    assert.equal(record.truncated, false);
    assert.equal(record.body, undefined, 'List endpoint loaded a long body');
    const expected = testCase.body.replaceAll(fixtureKey, '[REDACTED_API_KEY]');
    assert.equal(record.redacted, expected !== testCase.body);
    assert.equal(record.byteSize, Buffer.byteLength(expected));
    assert.equal(record.bodyHash, createHash('sha256').update(expected).digest('hex'));
    const [rows] = await db.execute('SELECT body_hash, byte_size, stored_byte_size FROM model_responses WHERE id = ?', [record.id]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].body_hash, record.bodyHash);
    const compressed = await readFile(join(storageRoot, 'model-responses', record.bodyHash.slice(0, 2), `${record.bodyHash}.txt.gz`));
    assert.equal(compressed.length, record.storedByteSize);
    assert.equal(gunzipSync(compressed).toString('utf8'), expected);
    const downloaded = await fetch(`${webOrigin}/api/v1/design-tasks/${task.id}/model-responses/${record.id}/body`);
    assert.equal(downloaded.status, 200);
    assert.match(downloaded.headers.get('content-type'), /text\/plain/);
    assert.match(downloaded.headers.get('content-disposition'), /attachment/);
    assert.equal(downloaded.headers.get('cache-control'), 'no-store');
    assert.equal(await downloaded.text(), expected);
    await api(`/design-tasks/${crypto.randomUUID()}/model-responses/${record.id}/body`, 'GET', undefined, 404);
    if (testCase.name === 'long-success') {
      assert.ok(record.byteSize > 1024 * 1024);
      assert.ok(record.storedByteSize < record.byteSize / 10);
    }
  }
  const exported = await fetch(`${webOrigin}/api/v1/projects/${project.id}/export`);
  assert.equal(exported.status, 200);
  const archive = Buffer.from(await exported.arrayBuffer());
  assert.ok(!archive.includes(Buffer.from('model-responses')));
  assert.ok(!archive.includes(Buffer.from(fixtureKey)));
  console.log(JSON.stringify({ status: 'passed', checks: ['multi-megabyte UTF-8 lossless gzip + MySQL index', 'successful and invalid JSON/schema responses', 'HTTP error body and key redaction', 'safe streamed download through Vite proxy', 'failed tasks preserve project revision', 'task-scoped access and export isolation'] }, null, 2));
} finally {
  try {
    for (const id of ids.projects) await api(`/projects/${id}`, 'DELETE', undefined, 204);
    for (const taskId of ids.tasks) {
      const [rows] = await db.execute('SELECT id FROM model_responses WHERE task_id = ?', [taskId]);
      assert.equal(rows.length, 1, 'Audit response metadata must survive project deletion');
      // Explicitly purge only this run's disposable fixtures, not normal audit history.
      await db.execute('DELETE FROM model_calls WHERE task_id = ?', [taskId]);
      await db.execute('DELETE FROM model_responses WHERE task_id = ?', [taskId]);
    }
    for (const kind of ['configs', 'models', 'providers']) for (const id of ids[kind]) await api(`/model-settings/${kind}/${id}`, 'DELETE', undefined, 204);
    // Only remove this run's unreferenced fixture bodies; never touch user archives.
    for (const hash of hashes) {
      const [rows] = await db.execute('SELECT id FROM model_responses WHERE body_hash = ? LIMIT 1', [hash]);
      if (rows.length === 0) await unlink(join(storageRoot, 'model-responses', hash.slice(0, 2), `${hash}.txt.gz`)).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  } finally {
    await db.end();
    await new Promise(resolve => fixture.close(resolve));
  }
}
