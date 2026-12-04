import type { Context } from 'koa';
import { createPreviewSessionSchema } from '@xhm-design/contracts';
import { z } from 'zod';
import { previewService, type PreviewService } from '../services/previews.js';

const idSchema = z.string().uuid();

export function createPreviewController(service: PreviewService = previewService) {
  return {
    async create(ctx: Context) {
      ctx.status = 201;
      ctx.body = await service.create(
        idSchema.parse(ctx.params.projectId),
        createPreviewSessionSchema.parse(ctx.request.body),
      );
    },
  };
}
