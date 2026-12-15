import type { ViewportMode, ViewportOrder } from '@xhm-design/contracts';

export const viewportWidths: Record<ViewportMode, number> = { desktop: 1280, tablet: 768, mobile: 390 };

export function moveViewport(order: ViewportOrder, source: ViewportMode, target: ViewportMode): ViewportOrder {
  const next: ViewportOrder = [...order];
  const from = order.indexOf(source);
  const to = order.indexOf(target);
  if (from < 0 || to < 0 || from === to) return next;
  next.splice(from, 1);
  next.splice(to, 0, source);
  return next;
}
