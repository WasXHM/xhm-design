import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const requireApi = createRequire(new URL('../apps/webapi/package.json', import.meta.url));
const { default: dotenv } = await import(requireApi.resolve('dotenv'));
dotenv.config({ path: new URL('../.env', import.meta.url).pathname });
const { createConnection } = await import(requireApi.resolve('mysql2/promise'));
const webOrigin = (process.env.XHM_WEB_ORIGIN ?? 'http://127.0.0.1:5173').replace(/\/$/, '');
const ids = [];
const initialOrder = ['desktop', 'tablet', 'mobile'];
const mobileOrder = ['mobile', 'desktop', 'tablet'];
const tabletOrder = ['tablet', 'mobile', 'desktop'];
const db = await createConnection({
  host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT ?? 3306),
  user: process.env.DATABASE_USER, password: process.env.DATABASE_PASSWORD, database: process.env.DATABASE_NAME,
});

async function api(path, { method = 'GET', body, status = 200 } = {}) {
  const response = await fetch(`${webOrigin}/api/v1${path}`, {
    method, headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const value = response.status === 204 ? undefined : await response.json();
  assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(value)}`);
  return value;
}

async function create(path, body) {
  const result = await api(path, { method: 'POST', body, status: 201 });
  ids.push(result.id);
  assert.deepEqual(result.viewportOrder, initialOrder);
  return result;
}

async function storedOrder(id) {
  const [rows] = await db.execute('SELECT viewport_order FROM projects WHERE id = ?', [id]);
  const value = rows[0].viewport_order;
  return typeof value === 'string' ? JSON.parse(value) : value;
}

try {
  const marker = `layout-${crypto.randomUUID()}`;
  const a = await create('/projects', { name: `${marker}-A` });
  const b = await create('/projects', { name: `${marker}-B` });
  await create('/projects/import', {
    name: `${marker}-import`,
    files: [{ path: 'index.html', contentBase64: Buffer.from('<h1>布局测试</h1>').toString('base64') }],
  });
  const saveOrder = (id, viewportOrder, status = 200) => api(`/projects/${id}/layout`, { method: 'PUT', body: { viewportOrder }, status });
  assert.deepEqual(await saveOrder(a.id, mobileOrder), { viewportOrder: mobileOrder });
  assert.deepEqual(await storedOrder(a.id), mobileOrder);
  assert.deepEqual(await storedOrder(b.id), initialOrder);
  const reopened = await api(`/projects/${a.id}`);
  assert.deepEqual(reopened.viewportOrder, mobileOrder);
  assert.equal(reopened.currentRevisionId, a.currentRevisionId);
  assert.equal(reopened.revisionNumber, a.revisionNumber);
  assert.deepEqual(reopened.files, a.files);

  for (const invalid of [[], ['mobile'], ['mobile', 'desktop', 'mobile'], ['mobile', 'desktop', 'unknown']]) {
    await saveOrder(a.id, invalid, 400);
    assert.deepEqual(await storedOrder(a.id), mobileOrder);
  }
  await saveOrder(crypto.randomUUID(), mobileOrder, 404);
  await saveOrder('not-an-id', mobileOrder, 400);

  await api(`/projects/${a.id}`, { method: 'PATCH', body: { name: `${marker}-renamed` } });
  const commit = await api(`/projects/${a.id}/file-operations`, { method: 'POST', body: {
    baseRevisionId: a.currentRevisionId, source: 'MANUAL', summary: '布局与文件版本独立',
    operations: [{ type: 'upsert', path: 'index.html', content: '<h1>文件保存不会清除默认布局</h1>' }],
  } });
  assert.deepEqual((await api(`/projects/${a.id}`)).viewportOrder, mobileOrder);
  await saveOrder(a.id, tabletOrder);
  await saveOrder(b.id, mobileOrder);
  const latest = await api(`/projects/${a.id}`);
  assert.deepEqual(latest.viewportOrder, tabletOrder);
  assert.equal(latest.currentRevisionId, commit.revisionId);
  assert.equal(latest.revisionNumber, commit.revisionNumber);
  assert.deepEqual((await api(`/projects/${b.id}`)).viewportOrder, mobileOrder);
  await saveOrder(a.id, initialOrder);
  assert.deepEqual(await storedOrder(a.id), initialOrder);

  console.log(JSON.stringify({ status: 'passed', checks: [
    'new and imported projects default to PC', 'MySQL stores the complete viewport order',
    'project reload and independent preferences', 'invalid orders do not overwrite saved data',
    'missing project validation', 'layout changes leave file revisions untouched',
    'file saves and renames preserve the default layout', 'all three defaults and reset to PC',
  ] }, null, 2));
} finally {
  try {
    for (const id of ids) await api(`/projects/${id}`, { method: 'DELETE', status: 204 });
  } finally {
    await db.end();
  }
}
