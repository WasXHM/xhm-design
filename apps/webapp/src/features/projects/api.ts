import {
  commitResultSchema,
  fileContentSchema,
  previewSessionSchema,
  projectDetailSchema,
  projectLayoutSchema,
  projectListSchema,
  revisionListSchema,
  renameFileResultSchema,
  type CreateProjectInput,
  type FileOperation,
  type ImportProjectInput,
  type ProjectLayout,
  type RenameFileInput,
} from '@xhm-design/contracts';
import { apiUrl, requestEmpty, requestJson } from '../../lib/api.js';

export function listProjects(signal?: AbortSignal) {
  return requestJson('/projects', projectListSchema, { signal });
}

export function getProject(projectId: string, signal?: AbortSignal) {
  return requestJson(`/projects/${encodeURIComponent(projectId)}`, projectDetailSchema, { signal });
}

export function createProject(input: CreateProjectInput) {
  return requestJson('/projects', projectDetailSchema, { method: 'POST', body: JSON.stringify(input) });
}

export function importProjectFolder(input: ImportProjectInput) {
  return requestJson('/projects/import', projectDetailSchema, { method: 'POST', body: JSON.stringify(input) });
}

export function renameProject(projectId: string, input: CreateProjectInput) {
  return requestJson(`/projects/${encodeURIComponent(projectId)}`, projectDetailSchema, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteProject(projectId: string) {
  return requestEmpty(`/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' });
}

export function saveProjectLayout(projectId: string, input: ProjectLayout) {
  return requestJson(`/projects/${encodeURIComponent(projectId)}/layout`, projectLayoutSchema, {
    method: 'PUT', body: JSON.stringify(input),
  });
}

export function readFile(projectId: string, path: string, signal?: AbortSignal) {
  return requestJson(
    `/projects/${encodeURIComponent(projectId)}/file?path=${encodeURIComponent(path)}`,
    fileContentSchema,
    { signal },
  );
}

export function renameFile(projectId: string, input: RenameFileInput) {
  return requestJson(`/projects/${encodeURIComponent(projectId)}/file/rename`, renameFileResultSchema, {
    method: 'POST', body: JSON.stringify(input),
  });
}

export function commitFiles(projectId: string, input: {
  baseRevisionId: string;
  summary: string;
  createCheckpoint?: boolean;
  operations: FileOperation[];
}) {
  return requestJson(`/projects/${encodeURIComponent(projectId)}/file-operations`, commitResultSchema, {
    method: 'POST',
    body: JSON.stringify({ source: 'MANUAL', createCheckpoint: false, ...input }),
  });
}

export function createPreview(projectId: string, revisionId: string, path: string, signal?: AbortSignal) {
  return requestJson(`/projects/${encodeURIComponent(projectId)}/preview-sessions`, previewSessionSchema, {
    method: 'POST',
    body: JSON.stringify({ revisionId, path }),
    signal,
  });
}

export function listRevisions(projectId: string, signal?: AbortSignal) {
  return requestJson(`/projects/${encodeURIComponent(projectId)}/revisions`, revisionListSchema, { signal });
}

export function restoreRevision(projectId: string, revisionId: string, baseRevisionId: string) {
  return requestJson(
    `/projects/${encodeURIComponent(projectId)}/revisions/${encodeURIComponent(revisionId)}/restore`,
    commitResultSchema,
    { method: 'POST', body: JSON.stringify({ baseRevisionId }) },
  );
}

export function exportUrl(projectId: string, revisionId: string) {
  return apiUrl(`/projects/${encodeURIComponent(projectId)}/export?revisionId=${encodeURIComponent(revisionId)}`);
}
