import Koa from 'koa';
import { env } from './config/env.js';
import { AppError } from './errors/AppError.js';
import { previewService, type PreviewService } from './services/previews.js';

function setPreviewHeaders(ctx: Koa.Context) {
  ctx.set('Content-Security-Policy', [
    "default-src 'none'",
    'sandbox allow-scripts',
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    "connect-src 'none'",
    "frame-src 'none'",
    "worker-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${env.WORKBENCH_ORIGIN}`,
  ].join('; '));
  ctx.set('Referrer-Policy', 'no-referrer');
  ctx.set('X-Content-Type-Options', 'nosniff');
  ctx.set('Cache-Control', 'private, no-store');
  ctx.set('Cross-Origin-Opener-Policy', 'same-origin');
}

export function createPreviewApp(service: PreviewService = previewService) {
  const app = new Koa();
  app.use(async ctx => {
    setPreviewHeaders(ctx);
    try {
      if (ctx.method !== 'GET' && ctx.method !== 'HEAD') throw new AppError(405, 'METHOD_NOT_ALLOWED', '不支持该请求方法。');
      const match = /^\/sessions\/([0-9a-f-]{36})\/(.+)$/.exec(ctx.path);
      if (!match) throw new AppError(404, 'NOT_FOUND', '预览资源不存在。');
      let path: string;
      try {
        path = match[2].split('/').map(segment => decodeURIComponent(segment)).join('/');
      } catch {
        throw new AppError(400, 'INVALID_PATH', '预览路径编码无效。');
      }
      const file = await service.read(match[1], path);
      ctx.type = file.mimeType;
      ctx.body = file.stream;
    } catch (error) {
      const failure = error instanceof AppError
        ? error
        : new AppError(500, 'INTERNAL_ERROR', '预览服务暂时不可用。');
      ctx.status = failure.status;
      ctx.type = 'text/plain; charset=utf-8';
      ctx.body = failure.message;
    }
  });
  return app;
}
