import type { Context } from 'koa';
import { commitFilesSchema, renameFileSchema } from '@xhm-design/contracts';
import { z } from 'zod';
import { fileService, type FileService } from '../services/files.js';
import { revisionService, type RevisionService } from '../services/revisions.js';

const idSchema = z.string().uuid();

export function createFileController(
  files: FileService = fileService,
  revisions: RevisionService = revisionService,
) {
  return {
    async rename(ctx: Context) {
      ctx.body = await revisions.rename(idSchema.parse(ctx.params.projectId), renameFileSchema.parse(ctx.request.body));
    },

    async read(ctx: Context) {
      const path = z.string().min(1).parse(ctx.query.path);
      const revisionId = ctx.query.revisionId === undefined ? undefined : idSchema.parse(ctx.query.revisionId);
      ctx.body = await files.read(idSchema.parse(ctx.params.projectId), path, revisionId);
    },

    async commit(ctx: Context) {
      const input = commitFilesSchema.parse(ctx.request.body);
      ctx.body = await revisions.commit(
        idSchema.parse(ctx.params.projectId),
        { ...input, source: 'MANUAL' },
      );
    },
  };
}
