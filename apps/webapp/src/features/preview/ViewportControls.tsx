import { useId, useState } from 'react';
import { Desktop, DeviceMobile, DeviceTablet, SpinnerGap } from '@phosphor-icons/react';
import type { ViewportMode, ViewportOrder } from '@xhm-design/contracts';
import { moveViewport, viewportWidths } from './viewport.js';

const modes = {
  desktop: { Icon: Desktop, label: 'PC' },
  tablet: { Icon: DeviceTablet, label: 'Tablet' },
  mobile: { Icon: DeviceMobile, label: 'Mobile' },
};

type Props = {
  order: ViewportOrder;
  viewport: ViewportMode;
  onSelect: (mode: ViewportMode) => void;
  onReorder: (order: ViewportOrder) => void;
  isSaving: boolean;
  error: Error | null;
  onRetry: () => void;
};

export function ViewportControls({ order, viewport, onSelect, onReorder, isSaving, error, onRetry }: Props) {
  const hintId = useId();
  const [dragged, setDragged] = useState<ViewportMode>();
  const [target, setTarget] = useState<ViewportMode>();
  const clearDrag = () => { setDragged(undefined); setTarget(undefined); };

  return (
    <div className="relative shrink-0">
      <p className="sr-only" id={hintId}>点击切换预览。拖拽按钮调整顺序，第一项为当前项目默认布局。也可聚焦按钮后按 Alt 加左右方向键排序。</p>
      <div className="flex items-center gap-1" role="group" aria-label="预览布局" aria-describedby={hintId} aria-busy={isSaving}>
        {order.map((mode, index) => {
          const { Icon, label } = modes[mode];
          return (
            <button
              aria-label={`${label}${index === 0 ? '，项目默认布局' : ''}`}
              aria-pressed={viewport === mode}
              className={`viewport-button ${viewport === mode ? 'viewport-button-active' : ''}`}
              data-dragging={dragged === mode || undefined}
              data-drop={target === mode && dragged && dragged !== mode ? (order.indexOf(dragged) > index ? 'before' : 'after') : undefined}
              disabled={isSaving}
              draggable={!isSaving}
              key={mode}
              onClick={() => onSelect(mode)}
              onDragStart={event => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', mode);
                setDragged(mode);
              }}
              onDragOver={event => {
                if (!dragged || isSaving) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                setTarget(mode);
              }}
              onDragLeave={event => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTarget(undefined);
              }}
              onDrop={event => {
                if (!dragged || isSaving) return;
                event.preventDefault();
                onReorder(moveViewport(order, dragged, mode));
                clearDrag();
              }}
              onDragEnd={clearDrag}
              onKeyDown={event => {
                if (!event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
                event.preventDefault();
                const adjacent = order[index + (event.key === 'ArrowLeft' ? -1 : 1)];
                if (adjacent && !isSaving) onReorder(moveViewport(order, mode, adjacent));
              }}
              title={`${label} · ${viewportWidths[mode]}px${index === 0 ? ' · 项目默认' : ''}；拖到最前设为默认（Alt + ←/→ 排序）`}
              type="button"
            >
              <Icon size={14} />
              <span>{label}</span>
              {index === 0 && <span className="viewport-default">默认</span>}
            </button>
          );
        })}
        {isSaving ? <SpinnerGap className="animate-spin text-[#8f4038]" size={12} aria-label="正在保存布局" /> : <span className="ml-1 hidden text-[10px] text-[#91897f] 2xl:inline" aria-hidden="true">拖拽排序</span>}
      </div>
      <p className="sr-only" role="status">{isSaving ? '正在保存项目布局' : `项目默认布局：${modes[order[0]].label}`}</p>
      {error && (
        <div className="absolute right-0 top-full z-10 mt-2 w-64 rounded-[3px] border border-[#dfc4be] bg-[#fff7f4] p-2 text-[12px] text-[#9a4038] shadow-sm" role="alert">
          <p>布局保存失败，已恢复原顺序。{error.message}</p>
          <button className="mt-1 underline" onClick={onRetry} type="button">重试保存</button>
        </div>
      )}
    </div>
  );
}
