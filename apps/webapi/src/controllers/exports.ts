import type { Context } from 'koa';
import { z } from 'zod';
import { exportService, type ExportService } from '../services/exports.js';

const idSchema = z.string().uuid();

export function createExportController(service: ExportService = exportService) {
  return {
    async download(ctx: Context) {
      const revisionId = ctx.query.revisionId === undefined ? undefined : idSchema.parse(ctx.query.revisionId);
      const result = await service.createArchive(idSchema.parse(ctx.params.projectId), revisionId);
      ctx.attachment(result.fileName);
      ctx.type = 'application/zip';
      ctx.set('X-XHM-Revision-Id', result.revisionId);
      ctx.body = result.stream;
    },
  };
}
