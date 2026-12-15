import { z } from 'zod';

export const viewportModeSchema = z.enum(['desktop', 'tablet', 'mobile']);
export const defaultViewportOrder = ['desktop', 'tablet', 'mobile'] as const;

// The first entry is the default; one permutation avoids two conflicting preferences.
export const viewportOrderSchema = z.tuple([viewportModeSchema, viewportModeSchema, viewportModeSchema])
  .refine(order => new Set(order).size === 3, '布局顺序必须包含 PC、Tablet、Mobile，且不能重复');

export const projectLayoutSchema = z.object({ viewportOrder: viewportOrderSchema }).strict();

export type ViewportMode = z.infer<typeof viewportModeSchema>;
export type ViewportOrder = z.infer<typeof viewportOrderSchema>;
export type ProjectLayout = z.infer<typeof projectLayoutSchema>;
