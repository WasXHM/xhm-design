import { extname } from 'node:path';
import type { CreatePreviewSessionInput } from '@xhm-design/contracts';
import { env } from '../config/env.js';
import { AppError } from '../errors/AppError.js';
import { projectRepository } from '../repositories/projects.js';
import { previewRepository } from '../repositories/previews.js';
import { blobStore, type LocalBlobStore } from '../storage/BlobStore.js';
import { normalizeProjectPath } from '../storage/pathGuard.js';

function encodeProjectPath(path: string) {
  return path.split('/').map(encodeURIComponent).join('/');
}

export function createPreviewService(store: LocalBlobStore = blobStore) {
  return {
    async create(projectId: string, input: CreatePreviewSessionInput) {
      const path = normalizeProjectPath(input.path);
      if (extname(path).toLowerCase() !== '.html') {
        throw new AppError(422, 'CHANGE_REJECTED', '预览入口必须是 HTML 文件。');
      }
      const files = await projectRepository.revisionFiles(projectId, input.revisionId);
      if (!files.some(file => file.path === path)) throw new AppError(404, 'FILE_NOT_FOUND', '预览页面不存在。');
      const expiresAt = new Date(Date.now() + env.PREVIEW_SESSION_TTL_SECONDS * 1000);
      const session = await previewRepository.create(projectId, input.revisionId, expiresAt);
      return {
        id: session.id,
        revisionId: session.revisionId,
        url: `${env.PREVIEW_ORIGIN}/sessions/${session.id}/${encodeProjectPath(path)}`,
        expiresAt: expiresAt.toISOString(),
      };
    },

    async read(sessionId: string, rawPath: string) {
      const path = normalizeProjectPath(rawPath);
      const session = await previewRepository.find(sessionId);
      if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
        throw new AppError(404, 'PREVIEW_SESSION_EXPIRED', '预览会话不存在或已过期。');
      }
      const file = await previewRepository.findFile(session.revisionId, path);
      if (!file) throw new AppError(404, 'FILE_NOT_FOUND', '预览资源不存在。');
      return {
        stream: store.getStream(file.blobHash),
        mimeType: file.mimeType,
      };
    },
  };
}

export const previewService = createPreviewService();
export type PreviewService = ReturnType<typeof createPreviewService>;
