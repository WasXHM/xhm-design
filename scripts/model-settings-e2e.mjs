import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';

// Uses only local fixture providers; no requests or credentials reach an external model service.
const requireApi = createRequire(new URL('../apps/webapi/package.json', import.meta.url));
const { default: dotenv } = await import(requireApi.resolve('dotenv'));
dotenv.config({ path: new URL('../.env', import.meta.url).pathname });
const { createConnection } = await import(requireApi.resolve('mysql2/promise'));
const webOrigin = process.env.XHM_WEB_ORIGIN ?? 'http://127.0.0.1:5173';
const ids = { providers: [], models: [], configs: [], projects: [] };
const received = [];
const marker = `model-settings-${crypto.randomUUID()}`;
const fixture = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  received.push({ path: req.url, authorization: req.headers.authorization, model: body.model });
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ status: 'completed', output_text: JSON.stringify({
    summary: `使用 ${body.model} 完成验证`,
    operations: [{ type: 'upsert', path: 'index.html', content: `<!doctype html><html><body><h1>${marker} ${body.model}</h1></body></html>` }],
  }) }));
});
fixture.listen(0, '127.0.0.1');
await once(fixture, 'listening');
const host = `http://127.0.0.1:${fixture.address().port}`;
const db = await createConnection({
  host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT ?? 3306),
  user: process.env.DATABASE_USER, password: process.env.DATABASE_PASSWORD, database: process.env.DATABASE_NAME,
});

async function api(path, { method = 'GET', body, status = 200, headers = {} } = {}) {
  const response = await fetch(`${webOrigin}/api/v1${path}`, {
    method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const value = response.status === 204 ? undefined : await response.json();
  assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(value)}`);
  return value;
}
async function create(kind, body) {
  const item = await api(`/model-settings/${kind}`, { method: 'POST', body, status: 201 });
  ids[kind].push(item.id);
  return item;
}
async function runTask(project, modelConfigId) {
  const task = await api(`/projects/${project.id}/design-tasks`, {
    method: 'POST', status: 202,
    body: { baseRevisionId: project.currentRevisionId, instruction: '验证所选模型组合', scope: { type: 'PAGE', targetPath: 'index.html' }, ...(modelConfigId ? { modelConfigId } : {}) },
  });
  for (let i = 0; i < 100; i++) {
    const current = await api(`/design-tasks/${task.taskId}`);
    if (['SUCCEEDED', 'FAILED', 'CONFLICT', 'CANCELLED'].includes(current.status)) {
      assert.equal(current.status, 'SUCCEEDED', JSON.stringify(current));
      return current;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Task did not finish');
}

try {
  const providerA = await create('providers', { name: `${marker} A`, host: `${host}/a/v1/`, apiKey: 'fixture-secret-a' });
  const providerB = await create('providers', { name: `${marker} B`, host: `${host}/b/v1`, apiKey: 'fixture-secret-b' });
  assert.equal(providerA.host, `${host}/a/v1`);
  assert.equal(providerA.hasApiKey, true);
  assert.equal(providerA.apiKey, undefined);
  assert.equal(providerA.apiKeyEncrypted, undefined);
  await api('/model-settings/providers', { method: 'POST', status: 409, body: { name: 'duplicate', host: `${host}/a/v1///`, apiKey: 'duplicate-key' } });
  await api(`/model-settings/providers/${providerA.id}`, { method: 'PUT', body: { name: `${marker} A updated`, host: providerA.host } });
  await api(`/model-settings/providers/${providerA.id}`, { method: 'PUT', status: 400, body: { name: 'unsafe change', host: `${host}/other` } });
  await api('/model-settings/providers', { method: 'POST', status: 403, headers: { Origin: 'https://untrusted.test' }, body: { name: 'blocked', host: `${host}/blocked`, apiKey: 'blocked-key' } });

  const modelA = await create('models', { name: `${marker} model A`, modelId: `${marker}-a` });
  const modelB = await create('models', { name: `${marker} model B`, modelId: `${marker}-b` });
  Object.assign(modelA, await api(`/model-settings/models/${modelA.id}`, { method: 'PUT', body: { name: `${marker} model A updated`, modelId: `${marker}-a-updated` } }));
  await api('/model-settings/models', { method: 'POST', status: 409, body: { name: 'duplicate', modelId: modelA.modelId } });
  const configA = await create('configs', { name: `${marker} combo A`, providerId: providerA.id, modelCatalogId: modelA.id });
  const configB = await create('configs', { name: `${marker} combo B`, providerId: providerB.id, modelCatalogId: modelB.id });
  Object.assign(configA, await api(`/model-settings/configs/${configA.id}`, { method: 'PUT', body: { name: `${marker} combo A updated`, providerId: providerA.id, modelCatalogId: modelA.id } }));
  await api('/model-settings/configs', { method: 'POST', status: 409, body: { name: 'duplicate', providerId: providerA.id, modelCatalogId: modelA.id } });
  await api('/model-settings/configs', { method: 'POST', status: 404, body: { name: 'missing', providerId: crypto.randomUUID(), modelCatalogId: modelA.id } });
  await api(`/model-settings/providers/${providerA.id}`, { method: 'DELETE', status: 409 });
  await api(`/model-settings/models/${modelA.id}`, { method: 'DELETE', status: 409 });

  const project = await api('/projects', { method: 'POST', status: 201, body: { name: marker } });
  ids.projects.push(project.id);
  await api(`/projects/${project.id}/model-selection`, { method: 'PUT', body: { modelConfigId: configA.id } });
  assert.deepEqual(await api(`/projects/${project.id}/model-selection`), { modelConfigId: configA.id });
  const taskA = await runTask(project); // Uses the project selection persisted in MySQL.
  assert.equal(taskA.modelConfigId, configA.id);
  assert.equal(taskA.providerHost, providerA.host);
  assert.equal(taskA.modelId, modelA.modelId);
  assert.deepEqual(received[0], { path: '/a/v1/responses', authorization: 'Bearer fixture-secret-a', model: modelA.modelId });

  await api(`/model-settings/providers/${providerB.id}`, { method: 'PUT', body: { name: providerB.name, host: `${host}/rotated/v1`, apiKey: 'fixture-rotated-b' } });
  const updatedProject = await api(`/projects/${project.id}`);
  const taskB = await runTask(updatedProject, configB.id);
  assert.equal(taskB.modelConfigId, configB.id);
  assert.deepEqual(received[1], { path: '/rotated/v1/responses', authorization: 'Bearer fixture-rotated-b', model: modelB.modelId });
  assert.deepEqual(await api(`/projects/${project.id}/model-selection`), { modelConfigId: configB.id });

  const [credentials] = await db.execute('SELECT host, api_key_encrypted FROM ai_providers WHERE id = ?', [providerA.id]);
  assert.equal(credentials[0].host, providerA.host);
  assert.ok(credentials[0].api_key_encrypted.startsWith('v1.'));
  assert.ok(!credentials[0].api_key_encrypted.includes('fixture-secret-a'));
  const [selection] = await db.execute('SELECT model_config_id FROM projects WHERE id = ?', [project.id]);
  assert.equal(selection[0].model_config_id, configB.id);
  const settings = await api('/model-settings');
  assert.ok(!JSON.stringify(settings).includes('fixture-secret'));
  assert.ok(!JSON.stringify(settings).includes('apiKeyEncrypted'));
  assert.ok(settings.configs.some(item => item.id === configA.id));

  await api(`/model-settings/configs/${configB.id}`, { method: 'DELETE', status: 204 });
  ids.configs = ids.configs.filter(id => id !== configB.id);
  assert.deepEqual(await api(`/projects/${project.id}/model-selection`), { modelConfigId: null });
  const historicalTask = await api(`/design-tasks/${taskB.id}`);
  assert.equal(historicalTask.modelConfigId, configB.id);
  assert.equal(historicalTask.providerHost, `${host}/rotated/v1`);
  const afterTasks = await api(`/projects/${project.id}`);
  await api(`/projects/${project.id}/design-tasks`, { method: 'POST', status: 404, body: {
    baseRevisionId: afterTasks.currentRevisionId, instruction: '失效组合不应创建任务', scope: { type: 'PROJECT' }, modelConfigId: configB.id,
  } });
  console.log(JSON.stringify({ status: 'passed', checks: [
    'provider/model/config CRUD and uniqueness', 'Host/key pairing and key rotation', 'reference deletion guards',
    'origin rejection', 'encrypted MySQL credentials', 'persisted project selection',
    'selected provider + model + key routed to local fixtures', 'task snapshots survive configuration deletion', 'deleted configurations fail before task creation',
  ] }, null, 2));
} finally {
  for (const id of ids.projects) await api(`/projects/${id}`, { method: 'DELETE', status: 204 });
  for (const id of ids.projects) {
    await db.execute('DELETE r FROM model_responses r JOIN model_calls c ON c.response_id = r.id WHERE c.project_id = ?', [id]);
    await db.execute('DELETE FROM model_calls WHERE project_id = ?', [id]);
  }
  for (const kind of ['configs', 'models', 'providers']) {
    for (const id of ids[kind]) await api(`/model-settings/${kind}/${id}`, { method: 'DELETE', status: 204 });
  }
  await db.end();
  await new Promise(resolve => fixture.close(resolve));
}
