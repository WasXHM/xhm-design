import { useLayoutEffect, useRef, useState } from 'react';

export function PreviewFrame({ url, viewportWidth }: { url: string; viewportWidth: number }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const frameHeight = 760;

  useLayoutEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const updateScale = () => {
      const style = getComputedStyle(node);
      const contentWidth = node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      setScale(Math.min(1, Math.max(0.35, contentWidth / viewportWidth)));
    };
    // Fit before paint; the surrounding grid must not size itself from the iframe.
    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(node);
    return () => observer.disconnect();
  }, [viewportWidth]);

  return (
    <div className="h-full overflow-auto bg-[#e9e5dc] p-3" ref={containerRef}>
      <div
        className="mx-auto overflow-hidden rounded-[3px] border border-[#c7c0b5] bg-white shadow-[0_24px_70px_-42px_rgba(54,46,37,0.55)]"
        style={{ width: viewportWidth * scale, height: frameHeight * scale }}
      >
        <iframe
          className="block border-0 bg-white"
          referrerPolicy="no-referrer"
          sandbox="allow-scripts"
          src={url}
          style={{
            width: viewportWidth,
            height: frameHeight,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
          title="XHM_Design 页面预览"
        />
      </div>
    </div>
  );
}
