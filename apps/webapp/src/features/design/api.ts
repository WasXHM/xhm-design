import {
  conversationMessagesSchema,
  createDesignTaskResponseSchema,
  designTaskSchema,
  modelStatusSchema,
  type CreateDesignTaskInput,
} from '@xhm-design/contracts';
import { z } from 'zod';
import { apiUrl, requestJson } from '../../lib/api.js';

const taskStreamPayloadSchema = z.object({
  taskId: z.string().uuid(),
  status: z.string().optional(),
  message: z.string().optional(),
  summary: z.string().optional(),
  errorCode: z.string().optional(),
  resultRevisionId: z.string().uuid().optional(),
  changedFiles: z.array(z.string()).optional(),
}).passthrough();

export function getModelStatus(signal?: AbortSignal) {
  return requestJson('/model/status', modelStatusSchema, { signal });
}

export function listDesignMessages(projectId: string, signal?: AbortSignal) {
  return requestJson(`/projects/${encodeURIComponent(projectId)}/messages`, conversationMessagesSchema, { signal });
}

export function createDesignTask(projectId: string, input: CreateDesignTaskInput) {
  return requestJson(`/projects/${encodeURIComponent(projectId)}/design-tasks`, createDesignTaskResponseSchema, {
    method: 'POST',
    body: JSON.stringify(input),
    headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
}

export function getDesignTask(taskId: string, signal?: AbortSignal) {
  return requestJson(`/design-tasks/${encodeURIComponent(taskId)}`, designTaskSchema, { signal });
}

export function cancelDesignTask(taskId: string) {
  return requestJson(`/design-tasks/${encodeURIComponent(taskId)}/cancel`, designTaskSchema, { method: 'POST' });
}

export function designTaskEventsUrl(taskId: string) {
  return apiUrl(`/design-tasks/${encodeURIComponent(taskId)}/events`);
}

export function parseTaskStreamPayload(value: string) {
  return taskStreamPayloadSchema.parse(JSON.parse(value));
}
