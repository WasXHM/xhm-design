import { PreviewSessionModel, RevisionFileModel } from '../models/index.js';

export const previewRepository = {
  create(projectId: string, revisionId: string, expiresAt: Date) {
    return PreviewSessionModel.create({ projectId, revisionId, expiresAt, revokedAt: null });
  },

  find(sessionId: string) {
    return PreviewSessionModel.findByPk(sessionId);
  },

  findFile(revisionId: string, path: string) {
    return RevisionFileModel.findOne({ where: { revisionId, path } });
  },
};
