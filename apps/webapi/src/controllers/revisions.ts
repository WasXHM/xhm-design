import type { Context } from 'koa';
import { restoreRevisionSchema } from '@xhm-design/contracts';
import { z } from 'zod';
import { revisionService, type RevisionService } from '../services/revisions.js';

const idSchema = z.string().uuid();

export function createRevisionController(service: RevisionService = revisionService) {
  return {
    async list(ctx: Context) {
      ctx.body = await service.list(idSchema.parse(ctx.params.projectId));
    },

    async restore(ctx: Context) {
      const input = restoreRevisionSchema.parse(ctx.request.body);
      ctx.body = await service.restore(
        idSchema.parse(ctx.params.projectId),
        idSchema.parse(ctx.params.revisionId),
        input.baseRevisionId,
      );
    },
  };
}
