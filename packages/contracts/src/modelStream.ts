import { z } from 'zod';

export const modelStreamProgressSchema = z.object({
  phase: z.enum(['connecting', 'connected', 'receiving', 'completed', 'failed']),
  eventType: z.string().max(80),
  startedAt: z.string().datetime(),
  lastActivityAt: z.string().datetime().nullable(),
  observedAt: z.string().datetime(),
  receivedBytes: z.number().int().nonnegative(),
  outputCharacters: z.number().int().nonnegative(),
  eventCount: z.number().int().nonnegative(),
}).strict();
export type ModelStreamProgress = z.infer<typeof modelStreamProgressSchema>;
