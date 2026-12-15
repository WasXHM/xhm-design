import { z } from 'zod';

export const modelResponseSchema = z.object({
  id: z.string().uuid(),
  taskId: z.string().uuid(),
  providerType: z.string(),
  modelId: z.string(),
  httpStatus: z.number().int().nullable(),
  contentType: z.string().nullable(),
  bodyHash: z.string().regex(/^[a-f0-9]{64}$/),
  byteSize: z.number().int().nonnegative(),
  storedByteSize: z.number().int().nonnegative(),
  compression: z.literal('gzip'),
  complete: z.boolean(),
  truncated: z.boolean(),
  redacted: z.boolean(),
  createdAt: z.string().datetime(),
});
export const modelResponseListSchema = z.object({ enabled: z.boolean(), items: z.array(modelResponseSchema) });
export type ModelResponse = z.infer<typeof modelResponseSchema>;
