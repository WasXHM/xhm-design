import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const webOrigin = process.env.XHM_WEB_ORIGIN ?? 'http://127.0.0.1:5173';
const apiOrigin = process.env.XHM_API_ORIGIN ?? 'http://127.0.0.1:3000';
let projectId;
let importedProjectId;
let temporaryDirectory;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function jsonRequest(origin, path, init) {
  const response = await fetch(`${origin}${path}`, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json', ...init.headers } : init?.headers,
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function expectOk(origin, path, init) {
  const result = await jsonRequest(origin, path, init);
  assert(result.response.ok, `${init?.method ?? 'GET'} ${path} failed: ${result.response.status} ${JSON.stringify(result.body)}`);
  return result;
}

try {
  const directHealth = await expectOk(apiOrigin, '/api/v1/health');
  assert(directHealth.response.headers.get('x-request-id'), 'Direct API health is missing X-Request-Id.');

  const proxyHealth = await expectOk(webOrigin, '/api/v1/health');
  assert(proxyHealth.body.service === '@xhm-design/webapi', 'Vite did not proxy health to the WebAPI.');

  const missing = await jsonRequest(webOrigin, '/api/v1/does-not-exist');
  assert(missing.response.status === 404, 'Unknown proxied API route did not remain a 404.');
  assert(missing.body?.error?.code === 'NOT_FOUND', 'Unknown proxied API route did not return the JSON error envelope.');

  const created = await expectOk(webOrigin, '/api/v1/projects', {
    method: 'POST',
    body: JSON.stringify({ name: `Phase 1 E2E ${new Date().toISOString()}` }),
  });
  projectId = created.body.id;
  const initialRevisionId = created.body.currentRevisionId;
  assert(created.response.status === 201, 'Project creation did not return 201.');
  assert(created.body.files.some(file => file.path === 'index.html'), 'Initial project is missing index.html.');

  const project = await expectOk(webOrigin, `/api/v1/projects/${projectId}`);
  assert(project.body.currentRevisionId === initialRevisionId, 'Project detail revision differs from creation result.');

  const indexFile = await expectOk(webOrigin, `/api/v1/projects/${projectId}/file?path=index.html`);
  assert(indexFile.body.content.includes('<!doctype html>'), 'index.html is not readable through the proxy.');

  const changedIndex = indexFile.body.content.replace('从一个真实页面开始。', 'Phase 1 端到端验收');
  const saved = await expectOk(webOrigin, `/api/v1/projects/${projectId}/file-operations`, {
    method: 'POST',
    body: JSON.stringify({
      baseRevisionId: initialRevisionId,
      source: 'AI',
      summary: 'Phase 1 手动保存验收',
      createCheckpoint: true,
      operations: [
        { type: 'upsert', path: 'index.html', content: changedIndex },
        { type: 'upsert', path: 'about.html', content: '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><title>关于</title></head><body><main>关于页面</main></body></html>' },
      ],
    }),
  });
  assert(saved.body.changedFiles.length === 2, 'Multi-file commit did not publish both files.');

  const conflict = await jsonRequest(webOrigin, `/api/v1/projects/${projectId}/file-operations`, {
    method: 'POST',
    body: JSON.stringify({
      baseRevisionId: initialRevisionId,
      summary: '过期保存',
      operations: [{ type: 'upsert', path: 'index.html', content: changedIndex }],
    }),
  });
  assert(conflict.response.status === 409 && conflict.body?.error?.code === 'REVISION_CONFLICT', 'Stale revision was not rejected with 409.');

  const invalidPath = await jsonRequest(webOrigin, `/api/v1/projects/${projectId}/file-operations`, {
    method: 'POST',
    body: JSON.stringify({
      baseRevisionId: saved.body.revisionId,
      summary: '非法路径',
      operations: [{ type: 'upsert', path: '../../.env', content: 'blocked' }],
    }),
  });
  assert([400, 422].includes(invalidPath.response.status), 'Path traversal candidate was not rejected.');

  const afterInvalid = await expectOk(webOrigin, `/api/v1/projects/${projectId}`);
  assert(afterInvalid.body.currentRevisionId === saved.body.revisionId, 'Rejected path changed the current revision.');

  const previewSession = await expectOk(webOrigin, `/api/v1/projects/${projectId}/preview-sessions`, {
    method: 'POST',
    body: JSON.stringify({ revisionId: saved.body.revisionId, path: 'about.html' }),
  });
  const preview = await fetch(previewSession.body.url);
  const previewHtml = await preview.text();
  assert(preview.ok && previewHtml.includes('关于页面'), 'Preview gateway did not serve the fixed revision page.');
  assert(preview.headers.get('content-security-policy')?.includes("connect-src 'none'"), 'Preview CSP is missing the network restriction.');
  assert(preview.headers.get('referrer-policy') === 'no-referrer', 'Preview is missing Referrer-Policy.');

  const history = await expectOk(webOrigin, `/api/v1/projects/${projectId}/revisions`);
  assert(history.body.items.some(item => item.id === initialRevisionId), 'Initial checkpoint is missing from history.');
  assert(history.body.items.some(item => item.id === saved.body.revisionId && item.source === 'MANUAL'), 'Manual checkpoint source was not enforced by the API.');

  const exportResponse = await fetch(`${webOrigin}/api/v1/projects/${projectId}/export?revisionId=${saved.body.revisionId}`);
  assert(exportResponse.ok, `ZIP export failed with ${exportResponse.status}.`);
  assert(exportResponse.headers.get('content-type')?.includes('application/zip'), 'ZIP export has the wrong content type.');
  temporaryDirectory = await mkdtemp(join(tmpdir(), 'xhm-phase1-e2e-'));
  const zipPath = join(temporaryDirectory, 'project.zip');
  await writeFile(zipPath, Buffer.from(await exportResponse.arrayBuffer()));
  const entries = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' }).trim().split('\n');
  assert(entries.some(entry => entry.endsWith('/index.html')), 'ZIP is missing index.html.');
  assert(entries.some(entry => entry.endsWith('/about.html')), 'ZIP is missing about.html.');
  assert(!entries.some(entry => /(^|\/)\.env($|\/)/.test(entry)), 'ZIP unexpectedly contains .env.');

  const restored = await expectOk(webOrigin, `/api/v1/projects/${projectId}/revisions/${initialRevisionId}/restore`, {
    method: 'POST',
    body: JSON.stringify({ baseRevisionId: saved.body.revisionId }),
  });
  assert(restored.body.revisionNumber > saved.body.revisionNumber, 'Restore did not create a new revision.');
  const restoredProject = await expectOk(webOrigin, `/api/v1/projects/${projectId}`);
  assert(!restoredProject.body.files.some(file => file.path === 'about.html'), 'Restore did not recover the initial manifest.');

  const projectList = await expectOk(webOrigin, '/api/v1/projects');
  assert(projectList.body.items.some(item => item.id === projectId), 'Created project is missing from the project list.');

  const imported = await expectOk(webOrigin, '/api/v1/projects/import', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Phase 1 Folder Import',
      files: [
        { path: 'pages/home.html', contentBase64: Buffer.from('<!doctype html><link rel="stylesheet" href="../styles/site.css"><h1>Imported</h1>').toString('base64') },
        { path: 'styles/site.css', contentBase64: Buffer.from('body { color: #333; }').toString('base64') },
        { path: 'assets/pixel.png', contentBase64: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64') },
      ],
    }),
  });
  importedProjectId = imported.body.id;
  assert(imported.response.status === 201, 'Folder import did not return 201.');
  assert(imported.body.revisionNumber === 1, 'Folder import did not create the initial revision.');
  assert(imported.body.files.some(file => file.path === 'pages/home.html'), 'Folder import lost the HTML relative path.');
  assert(imported.body.files.some(file => file.path === 'assets/pixel.png' && file.byteSize === 4), 'Folder import lost the binary asset.');
  const importedHtml = await expectOk(webOrigin, `/api/v1/projects/${importedProjectId}/file?path=pages%2Fhome.html`);
  assert(importedHtml.body.content.includes('Imported'), 'Imported HTML is not readable.');

  console.log(JSON.stringify({
    status: 'passed',
    projectFlow: 'create/read/commit/conflict/path-guard/preview/history/export/restore/list/delete',
    proxy: webOrigin,
    api: apiOrigin,
  }, null, 2));
} finally {
  if (projectId) {
    const response = await fetch(`${webOrigin}/api/v1/projects/${projectId}`, { method: 'DELETE' }).catch(() => null);
    if (response && response.status !== 204) console.error(`Cleanup returned ${response.status}.`);
  }
  if (importedProjectId) {
    const response = await fetch(`${webOrigin}/api/v1/projects/${importedProjectId}`, { method: 'DELETE' }).catch(() => null);
    if (response && response.status !== 204) console.error(`Imported project cleanup returned ${response.status}.`);
  }
  if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
}
