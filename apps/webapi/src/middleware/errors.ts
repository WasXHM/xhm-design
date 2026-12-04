import type { Middleware } from 'koa';
import { ForeignKeyConstraintError, UniqueConstraintError } from 'sequelize';
import { ZodError } from 'zod';
import { AppError } from '../errors/AppError.js';

export const errors: Middleware = async (ctx, next) => {
  try {
    await next();
  } catch (error) {
    let failure: AppError;

    if (error instanceof AppError) {
      failure = error;
    } else if (error instanceof ZodError) {
      failure = new AppError(
        400,
        'INVALID_ARGUMENT',
        '请求参数校验失败。',
        error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message })),
      );
    } else if (error instanceof UniqueConstraintError) {
      failure = new AppError(409, 'RESOURCE_CONFLICT', '资源已经存在。');
    } else if (error instanceof ForeignKeyConstraintError) {
      failure = new AppError(409, 'RESOURCE_REFERENCED', '资源仍被其他数据引用。');
    } else if (error && typeof error === 'object' && 'status' in error && (error.status === 400 || error.status === 413)) {
      failure = new AppError(Number(error.status), 'INVALID_BODY', '请求正文无效或超过大小限制。');
    } else {
      failure = new AppError(500, 'INTERNAL_ERROR', '服务暂时不可用。');
      console.error(JSON.stringify({
        requestId: ctx.state.requestId,
        error: error instanceof Error ? error.name : 'UnknownError',
      }));
    }

    ctx.status = failure.status;
    ctx.body = {
      error: {
        code: failure.code,
        message: failure.message,
        details: failure.details,
        requestId: String(ctx.state.requestId),
      },
    };
  }
};
