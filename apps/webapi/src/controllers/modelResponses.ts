import type { Context } from 'koa';
import { z } from 'zod';
import { modelResponseService } from '../services/modelResponses.js';

const id = z.string().uuid();
export function createModelResponseController(service = modelResponseService) {
  return {
    async list(ctx: Context) {
      ctx.set('Cache-Control', 'no-store');
      ctx.body = await service.list(id.parse(ctx.params.taskId));
    },
    async download(ctx: Context) {
      const responseId = id.parse(ctx.params.responseId);
      const stream = await service.download(id.parse(ctx.params.taskId), responseId);
      ctx.set('Cache-Control', 'no-store');
      ctx.set('Content-Security-Policy', "default-src 'none'; sandbox");
      ctx.set('X-Content-Type-Options', 'nosniff');
      ctx.type = 'text/plain; charset=utf-8';
      ctx.attachment(`model-response-${responseId}.txt`);
      ctx.body = stream;
    },
  };
}
