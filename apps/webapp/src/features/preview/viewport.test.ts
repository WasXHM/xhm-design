import { describe, expect, it } from 'vitest';
import { defaultViewportOrder, type ViewportOrder } from '@xhm-design/contracts';
import { moveViewport } from './viewport.js';

describe('viewport reordering', () => {
  it('moves Mobile to the front while keeping the other modes in order', () => {
    const original: ViewportOrder = [...defaultViewportOrder];
    expect(moveViewport(original, 'mobile', 'desktop')).toEqual(['mobile', 'desktop', 'tablet']);
    expect(original).toEqual(defaultViewportOrder);
  });

  it('supports moving to the middle, the end, and the same position', () => {
    const order: ViewportOrder = ['mobile', 'desktop', 'tablet'];
    expect(moveViewport(order, 'mobile', 'desktop')).toEqual(['desktop', 'mobile', 'tablet']);
    expect(moveViewport(order, 'mobile', 'tablet')).toEqual(['desktop', 'tablet', 'mobile']);
    expect(moveViewport(order, 'desktop', 'desktop')).toEqual(order);
  });
});
