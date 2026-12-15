import { PassThrough } from 'node:stream';
import { createDesignTaskSchema } from '@xhm-design/contracts';
import type { Context } from 'koa';
import { z } from 'zod';
import { designTaskService, type DesignTaskService } from '../services/designTasks.js';

const idSchema = z.string().uuid();
const eventIdSchema = z.coerce.number().int().nonnegative();

export function createDesignTaskController(tasks: DesignTaskService = designTaskService) {
  return {
    modelStatus(ctx: Context) {
      ctx.body = tasks.modelStatus();
    },

    async create(ctx: Context) {
      const projectId = idSchema.parse(ctx.params.projectId);
      const input = createDesignTaskSchema.parse(ctx.request.body);
      ctx.status = 202;
      ctx.body = await tasks.create(projectId, input, ctx.get('Idempotency-Key') || undefined);
    },

    async get(ctx: Context) {
      ctx.body = await tasks.get(idSchema.parse(ctx.params.taskId));
    },

    async cancel(ctx: Context) {
      ctx.body = await tasks.cancel(idSchema.parse(ctx.params.taskId));
    },

    async messages(ctx: Context) {
      ctx.body = await tasks.messages(idSchema.parse(ctx.params.projectId));
    },

    async events(ctx: Context) {
      const taskId = idSchema.parse(ctx.params.taskId);
      await tasks.get(taskId);
      const headerCursor = ctx.get('Last-Event-ID');
      const queryCursor = ctx.query.after;
      let cursor = eventIdSchema.parse(headerCursor || queryCursor || 0);
      const stream = new PassThrough();
      let closed = false;
      let pollTimer: NodeJS.Timeout | undefined;
      const close = () => {
        if (closed) return;
        closed = true;
        if (pollTimer) clearTimeout(pollTimer);
        clearInterval(heartbeatTimer);
        if (!stream.destroyed) stream.end();
      };

      ctx.res.once('close', close);
      ctx.status = 200;
      ctx.type = 'text/event-stream';
      ctx.set('Cache-Control', 'no-cache, no-transform');
      ctx.set('Connection', 'keep-alive');
      ctx.set('X-Accel-Buffering', 'no');
      ctx.body = stream;
      stream.write('retry: 1500\n\n');
      const heartbeat = () => {
        if (!closed) stream.write(`event: task.heartbeat\ndata: ${JSON.stringify({ taskId, timestamp: new Date().toISOString() })}\n\n`);
      };
      heartbeat();
      const heartbeatTimer = setInterval(heartbeat, 15_000);
      heartbeatTimer.unref();

      const poll = async () => {
        if (closed) return;
        try {
          const events = await tasks.eventsAfter(taskId, cursor);
          let terminalSeen = false;
          for (const event of events) {
            const id = Number(event.id);
            cursor = id;
            stream.write(`id: ${id}\nevent: ${event.eventType}\ndata: ${JSON.stringify(event.payloadJson)}\n\n`);
            if (['task.completed', 'task.failed', 'task.conflict', 'task.cancelled'].includes(event.eventType)) {
              terminalSeen = true;
            }
          }
          if (terminalSeen || (!events.length && !tasks.isActive((await tasks.get(taskId)).status))) {
            close();
            return;
          }
          pollTimer = setTimeout(() => void poll(), 300);
        } catch (error) {
          stream.destroy(error instanceof Error ? error : new Error('SSE polling failed'));
          close();
        }
      };
      void poll();
    },
  };
}
