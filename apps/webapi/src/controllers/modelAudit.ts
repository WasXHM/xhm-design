import type { Context } from 'koa';
import { z } from 'zod';
import { modelAuditQuerySchema } from '@xhm-design/contracts';
import { modelAuditService } from '../services/modelAudit.js';

const id = z.string().uuid();
export function createModelAuditController(service = modelAuditService) {
  return {
    async list(ctx: Context) { ctx.set('Cache-Control', 'no-store'); ctx.body = await service.list(modelAuditQuerySchema.parse(ctx.query)); },
    async usage(ctx: Context) { ctx.set('Cache-Control', 'no-store'); ctx.body = await service.usage(modelAuditQuerySchema.parse(ctx.query)); },
    async options(ctx: Context) { ctx.set('Cache-Control', 'no-store'); ctx.body = await service.options(); },
    async detail(ctx: Context) { ctx.set('Cache-Control', 'no-store'); ctx.body = await service.detail(id.parse(ctx.params.id)); },
    async download(ctx: Context) {
      const callId = id.parse(ctx.params.id);
      const stream = await service.download(callId);
      ctx.set('Cache-Control', 'no-store'); ctx.set('Content-Security-Policy', "default-src 'none'; sandbox"); ctx.set('X-Content-Type-Options', 'nosniff');
      ctx.type = 'text/plain; charset=utf-8'; ctx.attachment(`model-call-${callId}.txt`); ctx.body = stream;
    },
  };
}
