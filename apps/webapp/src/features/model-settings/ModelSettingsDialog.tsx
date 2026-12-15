import { useEffect, useRef } from 'react';
import { X } from '@phosphor-icons/react';
import type { ModelConfig } from '@xhm-design/contracts';
import { ModelSettingsPanel } from './ModelSettingsPanel.js';

export function ModelSettingsDialog({ onClose, onUse }: { onClose: () => void; onUse: (config: ModelConfig) => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className="model-settings-dialog" aria-labelledby="model-settings-title" onCancel={onClose} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="model-settings-dialog-content p-3">
      <header className="mb-1.5 flex shrink-0 items-center justify-between gap-3">
        <h1 id="model-settings-title" className="text-[14px] font-semibold">AI 模型配置</h1>
        <button className="icon-button" type="button" aria-label="关闭模型配置" onClick={onClose}><X size={20} /></button>
      </header>
      <ModelSettingsPanel onUse={onUse} />
    </div>
  </dialog>;
}
