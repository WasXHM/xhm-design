import { AppError } from '../errors/AppError.js';
import { projectRepository } from '../repositories/projects.js';
import { blobStore, type LocalBlobStore } from '../storage/BlobStore.js';
import { assertTextPath, normalizeProjectPath } from '../storage/pathGuard.js';

export function createFileService(store: LocalBlobStore = blobStore) {
  return {
    async read(projectId: string, rawPath: string, requestedRevisionId?: string) {
      const path = normalizeProjectPath(rawPath);
      assertTextPath(path);
      const project = await projectRepository.requireProject(projectId);
      const revisionId = requestedRevisionId ?? project.currentRevisionId!;
      const manifest = requestedRevisionId
        ? await projectRepository.revisionFiles(projectId, revisionId)
        : await projectRepository.currentFiles(projectId);
      const file = manifest.find(entry => entry.path === path);
      if (!file) throw new AppError(404, 'FILE_NOT_FOUND', '文件不存在。');
      return {
        projectId,
        revisionId,
        path,
        content: (await store.getBuffer(file.blobHash)).toString('utf8'),
        mimeType: file.mimeType,
        hash: file.blobHash,
      };
    },
  };
}

export const fileService = createFileService();
export type FileService = ReturnType<typeof createFileService>;
