import { z } from 'zod';
import { modelResponseSchema } from './modelResponses.js';

const count = z.number().int().nonnegative().safe();
export const modelCallStatusSchema = z.enum(['RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'INTERRUPTED', 'LEGACY']);
export const tokenUsageSchema = z.object({
  inputTokens: count.nullable(), outputTokens: count.nullable(), totalTokens: count.nullable(),
  cachedInputTokens: count.nullable(), cacheWriteTokens: count.nullable(), reasoningOutputTokens: count.nullable(),
  totalTokensSource: z.enum(['reported', 'calculated', 'unavailable']),
});
export const modelCallSchema = z.object({
  id: z.string().uuid(), taskId: z.string().uuid(), projectId: z.string().uuid(), conversationId: z.string().uuid(),
  projectName: z.string(), providerId: z.string().uuid().nullable(), providerType: z.string(),
  providerName: z.string(), providerHost: z.string().nullable(), modelConfigId: z.string().uuid().nullable(),
  modelCatalogId: z.string().uuid().nullable(), modelName: z.string(), modelId: z.string(),
  returnedModelId: z.string().nullable(), upstreamRequestId: z.string().nullable(), upstreamResponseId: z.string().nullable(),
  status: modelCallStatusSchema, httpStatus: z.number().int().nullable(),
  errorCode: z.string().nullable(), errorMessage: z.string().nullable(),
  startedAt: z.string().datetime(), finishedAt: z.string().datetime().nullable(), durationMs: count.nullable(),
  captureEnabled: z.boolean(), responseId: z.string().uuid().nullable(),
  usage: tokenUsageSchema,
});
export const modelAuditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  providerId: z.union([z.string().uuid(), z.literal('default')]).optional(),
  modelId: z.string().trim().min(1).max(160).optional(),
  projectId: z.string().uuid().optional(), conversationId: z.string().uuid().optional(),
  status: modelCallStatusSchema.optional(),
  from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional(),
}).strict().refine(query => !query.from || !query.to || Date.parse(query.from) < Date.parse(query.to), '结束时间必须晚于开始时间');
export const modelUsageSummarySchema = z.object({
  calls: count, succeededCalls: count, failedCalls: count, cancelledCalls: count,
  interruptedCalls: count, runningCalls: count, legacyCalls: count, unknownUsageCalls: count,
  inputTokens: count, outputTokens: count, totalTokens: count,
  cachedInputTokens: count, cacheWriteTokens: count, reasoningOutputTokens: count,
});
export const modelUsageSchema = modelUsageSummarySchema.extend({
  providerId: z.string().uuid().nullable(), providerType: z.string(), providerName: z.string(), providerHost: z.string().nullable(),
  modelId: z.string(), modelName: z.string(),
});
const pagination = { total: count, page: count, pageSize: count, summary: modelUsageSummarySchema };
export const modelCallListSchema = z.object({ ...pagination, items: z.array(modelCallSchema) });
export const modelUsageListSchema = z.object({ ...pagination, items: z.array(modelUsageSchema) });
export const modelCallDetailSchema = modelCallSchema.extend({ response: modelResponseSchema.nullable() });
export const modelAuditOptionsSchema = z.object({
  providers: z.array(z.object({ id: z.string().uuid().nullable(), name: z.string() })),
  models: z.array(z.object({ modelId: z.string(), name: z.string() })),
});
export type TokenUsage = z.infer<typeof tokenUsageSchema>;
export type ModelCallStatus = z.infer<typeof modelCallStatusSchema>;
export type ModelCall = z.infer<typeof modelCallSchema>;
export type ModelAuditQuery = z.infer<typeof modelAuditQuerySchema>;
export type ModelUsageSummary = z.infer<typeof modelUsageSummarySchema>;
export type ModelUsage = z.infer<typeof modelUsageSchema>;
