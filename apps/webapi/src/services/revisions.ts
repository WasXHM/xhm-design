import { renameFileSchema, type CommitFilesInput, type CommitResult, type RenameFileInput, type RenameFileResult } from '@xhm-design/contracts';
import { AppError } from '../errors/AppError.js';
import { projectRepository } from '../repositories/projects.js';
import { blobStore, type LocalBlobStore } from '../storage/BlobStore.js';
import { assertTextPath, mimeTypeForPath, normalizeProjectPath } from '../storage/pathGuard.js';

const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;
const MAX_PROJECT_BYTES = 50 * 1024 * 1024;
const MAX_PROJECT_FILES = 100;

export function createRevisionService(store: LocalBlobStore = blobStore) {
  return {
    async rename(projectId: string, input: RenameFileInput): Promise<RenameFileResult> {
      const request = renameFileSchema.parse(input);
      const path = normalizeProjectPath(request.path);
      const parent = path.slice(0, path.lastIndexOf('/') + 1);
      const nextPath = normalizeProjectPath(`${parent}${request.name}`);
      const project = await projectRepository.requireProject(projectId);
      if (project.currentRevisionId !== request.baseRevisionId) {
        throw new AppError(409, 'REVISION_CONFLICT', '项目已被其他操作更新，请检查最新版本后重试。');
      }
      const current = await projectRepository.currentFiles(projectId);
      const original = current.find(file => file.path === path);
      if (!original) throw new AppError(404, 'FILE_NOT_FOUND', '原文件不存在，请刷新文件列表。');
      if (nextPath === path) throw new AppError(422, 'NO_CHANGES', '文件名没有发生变化。');
      if (current.some(file => file.path === nextPath)) {
        throw new AppError(409, 'FILE_ALREADY_EXISTS', '该目录下已存在同名文件，请使用其他名称。');
      }
      const manifest = current.map(file => file.path === path
        ? { ...file, path: nextPath, mimeType: mimeTypeForPath(nextPath) } : file)
        .sort((a, b) => a.path.localeCompare(b.path));
      if (!manifest.some(file => file.path.toLowerCase().endsWith('.html'))) {
        throw new AppError(422, 'CHANGE_REJECTED', '项目至少需要保留一个 HTML 页面。');
      }
      const changedFiles = new Set([path, nextPath]);
      const committed = await projectRepository.commit({
        projectId, baseRevisionId: request.baseRevisionId, source: 'MANUAL',
        summary: `重命名 ${path} → ${nextPath}`.slice(0, 500), isCheckpoint: true, checkpointBase: true, manifest, changedFiles,
      });
      return { ...committed, changedFiles: [...changedFiles].sort(), isCheckpoint: true, path: nextPath };
    },

    async commit(projectId: string, input: CommitFilesInput, taskId?: string): Promise<CommitResult> {
      const project = await projectRepository.requireProject(projectId);
      if (project.currentRevisionId !== input.baseRevisionId) {
        throw new AppError(409, 'REVISION_CONFLICT', '项目已被其他操作更新，请检查最新版本后重试。', {
          expectedRevisionId: input.baseRevisionId,
          currentRevisionId: project.currentRevisionId,
        });
      }

      const current = await projectRepository.currentFiles(projectId);
      const manifest = new Map(current.map(file => [file.path, file]));
      const changedFiles = new Set<string>();
      const operationPaths = new Set<string>();

      for (const operation of input.operations) {
        const path = normalizeProjectPath(operation.path);
        if (operationPaths.has(path)) throw new AppError(400, 'INVALID_ARGUMENT', '同一次提交中存在重复文件路径。');
        operationPaths.add(path);

        if (operation.type === 'delete') {
          if (!manifest.has(path)) throw new AppError(404, 'FILE_NOT_FOUND', `文件 ${path} 不存在。`);
          manifest.delete(path);
          changedFiles.add(path);
          continue;
        }

        assertTextPath(path);
        const byteSize = Buffer.byteLength(operation.content, 'utf8');
        if (byteSize > MAX_TEXT_FILE_BYTES) throw new AppError(413, 'CONTENT_TOO_LARGE', `文件 ${path} 超过大小限制。`);
        const stored = await store.putText(operation.content);
        const previous = manifest.get(path);
        if (previous?.blobHash === stored.hash) continue;
        manifest.set(path, {
          path,
          blobHash: stored.hash,
          byteSize: stored.byteSize,
          mimeType: mimeTypeForPath(path),
          lastRevisionId: previous?.lastRevisionId ?? input.baseRevisionId,
        });
        changedFiles.add(path);
      }

      const nextManifest = [...manifest.values()].sort((a, b) => a.path.localeCompare(b.path));
      if (changedFiles.size === 0) throw new AppError(422, 'NO_CHANGES', '文件内容没有发生变化。');
      if (nextManifest.length > MAX_PROJECT_FILES) throw new AppError(413, 'CONTENT_TOO_LARGE', '项目文件数量超过限制。');
      if (nextManifest.reduce((sum, file) => sum + file.byteSize, 0) > MAX_PROJECT_BYTES) {
        throw new AppError(413, 'CONTENT_TOO_LARGE', '项目当前内容总量超过限制。');
      }
      if (!nextManifest.some(file => file.path.toLowerCase().endsWith('.html'))) {
        throw new AppError(422, 'CHANGE_REJECTED', '项目至少需要保留一个 HTML 页面。');
      }

      const committed = await projectRepository.commit({
        projectId,
        baseRevisionId: input.baseRevisionId,
        source: input.source,
        taskId,
        summary: input.summary,
        isCheckpoint: input.createCheckpoint,
        manifest: nextManifest,
        changedFiles,
      });
      return {
        ...committed,
        changedFiles: [...changedFiles].sort(),
        isCheckpoint: input.createCheckpoint,
      };
    },

    async restore(projectId: string, revisionId: string, baseRevisionId: string): Promise<CommitResult> {
      const project = await projectRepository.requireProject(projectId);
      if (project.currentRevisionId !== baseRevisionId) {
        throw new AppError(409, 'REVISION_CONFLICT', '项目已被其他操作更新，请检查最新版本后重试。');
      }
      const [current, target] = await Promise.all([
        projectRepository.currentFiles(projectId),
        projectRepository.revisionFiles(projectId, revisionId),
      ]);
      const currentMap = new Map(current.map(file => [file.path, file.blobHash]));
      const targetMap = new Map(target.map(file => [file.path, file.blobHash]));
      const currentFiles = new Map(current.map(file => [file.path, file]));
      const changedFiles = new Set<string>();
      for (const path of new Set([...currentMap.keys(), ...targetMap.keys()])) {
        if (currentMap.get(path) !== targetMap.get(path)) changedFiles.add(path);
      }
      if (changedFiles.size === 0) throw new AppError(422, 'NO_CHANGES', '当前项目已经与该版本一致。');
      const committed = await projectRepository.commit({
        projectId,
        baseRevisionId,
        source: 'RESTORE',
        summary: `恢复到历史版本 ${revisionId.slice(0, 8)}`,
        isCheckpoint: true,
        manifest: target.map(file => currentMap.get(file.path) === file.blobHash
          ? { ...file, lastRevisionId: currentFiles.get(file.path)!.lastRevisionId }
          : file),
        changedFiles,
      });
      return { ...committed, changedFiles: [...changedFiles].sort(), isCheckpoint: true };
    },

    async list(projectId: string) {
      const revisions = await projectRepository.revisions(projectId);
      return {
        items: revisions.map(revision => ({
          id: revision.id,
          number: Number(revision.number),
          source: revision.source,
          isCheckpoint: revision.isCheckpoint,
          summary: revision.summary,
          parentRevisionId: revision.parentRevisionId,
          createdAt: revision.createdAt.toISOString(),
        })),
      };
    },
  };
}

export const revisionService = createRevisionService();
export type RevisionService = ReturnType<typeof createRevisionService>;
