import assert from 'node:assert/strict';

const origin = (process.env.XHM_WEB_ORIGIN ?? 'http://127.0.0.1:5173').replace(/\/$/, '');
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const home = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>重命名验收</title><h1>文件重命名验收</h1><p>页面内容应保持不变。</p></html>';
let projectId, keepFixture = false;

async function api(path, { method = 'GET', body, status = 200 } = {}) {
  const response = await fetch(`${origin}/api/v1${path}`, {
    method, headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15_000),
  });
  const result = response.status === 204 ? undefined : await response.json();
  assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(result)}`);
  return result;
}

async function preview(revisionId, path) {
  const session = await api(`/projects/${projectId}/preview-sessions`, { method: 'POST', status: 201, body: { revisionId, path } });
  const response = await fetch(session.url, { signal: AbortSignal.timeout(15_000) });
  assert.equal(response.status, 200);
  return response;
}

try {
  await api('/health');
  const initial = await api('/projects/import', { method: 'POST', status: 201, body: {
    name: `文件重命名验收 ${crypto.randomUUID().slice(0, 8)}`,
    files: [
      { path: 'index.html', contentBase64: Buffer.from(home).toString('base64') },
      { path: 'pages/home.html', contentBase64: Buffer.from(home).toString('base64') },
      { path: 'pages/taken.html', contentBase64: Buffer.from('<h1>同名保护</h1>').toString('base64') },
      { path: 'assets/pixel.png', contentBase64: pixel.toString('base64') },
    ],
  } });
  projectId = initial.id;
  let revisionId = initial.currentRevisionId;
  const rename = (path, name, status = 200, baseRevisionId = revisionId) => api(`/projects/${projectId}/file/rename`, { method: 'POST', status, body: { baseRevisionId, path, name } });
  const read = path => api(`/projects/${projectId}/file?path=${encodeURIComponent(path)}`);
  const savedContent = `${home}\n<!-- 已保存的编辑内容 -->`;
  const saved = await api(`/projects/${projectId}/file-operations`, { method: 'POST', body: {
    baseRevisionId: revisionId, summary: '重命名前保存',
    operations: [{ type: 'upsert', path: 'pages/home.html', content: savedContent }],
  } });
  revisionId = saved.revisionId;
  const original = await read('pages/home.html');

  const renamed = await rename('pages/home.html', '首页.html');
  revisionId = renamed.revisionId;
  assert.equal(renamed.path, 'pages/首页.html');
  assert.equal(renamed.isCheckpoint, true);
  assert.deepEqual(renamed.changedFiles, ['pages/home.html', 'pages/首页.html']);
  const current = await api(`/projects/${projectId}`);
  assert.equal(current.files.length, initial.files.length);
  assert(!current.files.some(file => file.path === 'pages/home.html'));
  assert(current.files.some(file => file.path === renamed.path && file.lastRevisionId === revisionId));
  const newFile = await read(renamed.path);
  assert.equal(newFile.content, original.content);
  assert.equal(newFile.hash, original.hash);
  await api(`/projects/${projectId}/file?path=pages/home.html`, { status: 404 });
  assert((await (await preview(revisionId, renamed.path)).text()).includes('文件重命名验收'));
  assert((await (await preview(initial.currentRevisionId, 'pages/home.html')).text()).includes('文件重命名验收'));

  for (const [path, name, status, code] of [
    ['pages/首页.html', 'taken.html', 409, 'FILE_ALREADY_EXISTS'],
    ['pages/首页.html', '首页.html', 422, 'NO_CHANGES'],
    ['missing.html', 'new.html', 404, 'FILE_NOT_FOUND'],
    ['index.html', '../escape.html', 400, 'INVALID_ARGUMENT'],
    ['index.html', 'bad.exe', 422, 'CHANGE_REJECTED'],
  ]) {
    assert.equal((await rename(path, name, status)).error.code, code);
    assert.equal((await api(`/projects/${projectId}`)).currentRevisionId, revisionId);
  }
  assert.equal((await rename('index.html', 'other.html', 409, initial.currentRevisionId)).error.code, 'REVISION_CONFLICT');
  assert.equal((await read('pages/taken.html')).content, '<h1>同名保护</h1>');

  const binary = await rename('assets/pixel.png', '图标.png');
  revisionId = binary.revisionId;
  // A preview session for an HTML entry can also serve binary assets from that snapshot.
  const page = await preview(revisionId, 'index.html');
  const assetUrl = new URL('assets/%E5%9B%BE%E6%A0%87.png', page.url);
  const asset = await fetch(assetUrl);
  assert.equal(asset.status, 200);
  assert.deepEqual(Buffer.from(await asset.arrayBuffer()), pixel);

  const history = await api(`/projects/${projectId}/revisions`);
  assert(history.items.some(item => item.id === renamed.revisionId && item.source === 'MANUAL' && item.summary.includes('重命名')));
  assert(history.items.some(item => item.id === saved.revisionId), 'The version immediately before rename must be restorable, including manual edits.');
  const undoRename = await api(`/projects/${projectId}/revisions/${saved.revisionId}/restore`, { method: 'POST', body: { baseRevisionId: revisionId } });
  revisionId = undoRename.revisionId;
  assert.equal((await read('pages/home.html')).content, savedContent);
  const restored = await api(`/projects/${projectId}/revisions/${initial.currentRevisionId}/restore`, { method: 'POST', body: { baseRevisionId: revisionId } });
  revisionId = restored.revisionId;
  assert.deepEqual((await api(`/projects/${projectId}`)).files.map(file => file.path).sort(), initial.files.map(file => file.path).sort());
  assert.equal((await read('pages/home.html')).content, home);

  // Two concurrent requests use the same base: exactly one may publish a snapshot.
  const request = (path, name) => fetch(`${origin}/api/v1/projects/${projectId}/file/rename`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ baseRevisionId: revisionId, path, name }),
  });
  const races = await Promise.all([request('index.html', 'INDEX.HTML'), request('pages/home.html', 'landing.html')]);
  assert.deepEqual(races.map(result => result.status).sort(), [200, 409]);
  const winner = await races.find(result => result.status === 200).json();
  const conflict = await races.find(result => result.status === 409).json();
  assert.equal(conflict.error.code, 'REVISION_CONFLICT');
  const afterRace = await api(`/projects/${projectId}`);
  assert.equal(afterRace.currentRevisionId, winner.revisionId);
  assert.equal(afterRace.files.length, initial.files.length);
  await api(`/projects/${projectId}/revisions/${initial.currentRevisionId}/restore`, { method: 'POST', body: { baseRevisionId: winner.revisionId } });

  keepFixture = process.env.XHM_KEEP_FIXTURE === '1';
  console.log(JSON.stringify({ status: 'passed', checks: ['directory and Unicode filename', 'content/hash preservation', 'new and historical previews', 'duplicate/invalid/missing filename protection', 'binary asset preservation', 'history and restore', 'concurrent revision conflict'], ...(keepFixture ? { projectId, url: `${origin}/projects/${projectId}` } : {}) }, null, 2));
} finally {
  if (projectId && !keepFixture) await api(`/projects/${projectId}`, { method: 'DELETE', status: 204 });
}
