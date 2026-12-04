import { randomUUID } from 'node:crypto';
import cors from '@koa/cors';
import Koa from 'koa';
import bodyParser from 'koa-bodyparser';
import helmet from 'koa-helmet';
import { env } from './config/env.js';
import { AppError } from './errors/AppError.js';
import { errors } from './middleware/errors.js';
import { createRouter } from './routes/index.js';

export function createApp() {
  const app = new Koa();
  const router = createRouter();
  const jsonParser = bodyParser({ enableTypes: ['json'], jsonLimit: '3mb' });
  const folderImportParser = bodyParser({ enableTypes: ['json'], jsonLimit: '70mb' });

  app.use(async (ctx, next) => {
    ctx.state.requestId = randomUUID();
    ctx.set('X-Request-Id', ctx.state.requestId);
    await next();
  });
  app.use(errors);
  app.use(helmet());
  app.use(cors({
    credentials: true,
    origin: ctx => {
      const origin = ctx.get('Origin');
      return !origin || origin === env.CORS_ORIGIN ? origin || env.CORS_ORIGIN : '';
    },
  }));
  app.use(async (ctx, next) => {
    const origin = ctx.get('Origin');
    if (origin && origin !== env.CORS_ORIGIN && !['GET', 'HEAD', 'OPTIONS'].includes(ctx.method)) {
      throw new AppError(403, 'ORIGIN_REJECTED', '请求来源不在允许范围内。');
    }
    await next();
  });
  app.use((ctx, next) => (
    ctx.method === 'POST' && ctx.path === '/api/v1/projects/import'
      ? folderImportParser(ctx, next)
      : jsonParser(ctx, next)
  ));
  app.use(async (ctx, next) => {
    const startedAt = Date.now();
    try {
      await next();
    } finally {
      if (env.NODE_ENV !== 'test') {
        console.info(JSON.stringify({
          requestId: ctx.state.requestId,
          method: ctx.method,
          path: ctx.path,
          status: ctx.status,
          durationMs: Date.now() - startedAt,
        }));
      }
    }
  });
  app.use(router.routes());
  app.use(router.allowedMethods());
  app.use(() => {
    throw new AppError(404, 'NOT_FOUND', '接口不存在。');
  });

  return app;
}
