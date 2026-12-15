import { describe, expect, it } from 'vitest';
import { defaultViewportOrder, projectLayoutSchema } from './projectLayout.js';

describe('project layout contracts', () => {
  it('keeps PC first by default and accepts every complete permutation', () => {
    expect(defaultViewportOrder[0]).toBe('desktop');
    for (const first of defaultViewportOrder) {
      const rest = defaultViewportOrder.filter(mode => mode !== first);
      for (const tail of [rest, [...rest].reverse()]) {
        const viewportOrder = [first, ...tail];
        expect(projectLayoutSchema.parse({ viewportOrder })).toEqual({ viewportOrder });
      }
    }
  });

  it.each([
    {},
    { viewportOrder: null },
    { viewportOrder: [] },
    { viewportOrder: ['mobile'] },
    { viewportOrder: ['desktop', 'tablet', 'desktop'] },
    { viewportOrder: ['desktop', 'tablet', 'watch'] },
    { viewportOrder: ['desktop', 'tablet', 'mobile', 'desktop'] },
    { viewportOrder: ['desktop', 'tablet', 'mobile'], defaultViewport: 'mobile' },
  ])('rejects missing, duplicate, unknown, or conflicting layout preferences: %j', input => {
    expect(projectLayoutSchema.safeParse(input).success).toBe(false);
  });
});
