import { useEffect, useRef, useState, type FormEvent } from 'react';
import { renameFileSchema } from '@xhm-design/contracts';
import { X } from '@phosphor-icons/react';

export function RenameFileDialog({ path, busy, blockedReason, error, onClose, onRename }: {
  path: string;
  busy: boolean;
  blockedReason?: string;
  error?: Error | null;
  onClose: () => void;
  onRename: (name: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const originalName = path.slice(path.lastIndexOf('/') + 1);
  const [name, setName] = useState(originalName);
  const [validationError, setValidationError] = useState('');
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    input.current?.focus();
    input.current?.setSelectionRange(0, originalName.lastIndexOf('.') > 0 ? originalName.lastIndexOf('.') : originalName.length);
    return () => element.close();
  }, [originalName]);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || blockedReason) return;
    const parsed = renameFileSchema.shape.name.safeParse(name);
    if (!parsed.success) { setValidationError(parsed.error.issues[0]?.message ?? '文件名无效'); return; }
    if (parsed.data === originalName) { setValidationError('文件名没有发生变化。'); return; }
    setValidationError('');
    onRename(parsed.data);
  }
  return <dialog ref={dialog} className="file-rename-dialog" aria-labelledby="file-rename-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }} onClick={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <form onSubmit={submit} className="p-4" aria-busy={busy}>
      <header className="mb-3 flex items-center justify-between gap-2"><h2 id="file-rename-title" className="text-[13px] font-semibold">重命名文件</h2><button type="button" className="icon-button" aria-label="关闭重命名" disabled={busy} onClick={onClose}><X size={15} /></button></header>
      <p className="mb-3 break-all font-mono text-[11px] text-[#847b70]">{path}</p>
      <label className="settings-field" htmlFor="file-rename-name">新文件名
        <input ref={input} id="file-rename-name" className="settings-input font-mono" value={name} disabled={busy} maxLength={255} required aria-describedby="file-rename-help" onChange={event => { setName(event.target.value); setValidationError(''); }} />
      </label>
      <p id="file-rename-help" className="settings-help mt-2">保留所在目录。引用旧文件名的链接需要同步修改；可通过历史版本恢复。</p>
      {(blockedReason || validationError || error) && <p className="mt-2 text-[11px] leading-5 text-[#9a4038]" role="alert">{blockedReason || validationError || error?.message}</p>}
      <footer className="mt-4 flex justify-end gap-2"><button type="button" className="audit-button" disabled={busy} onClick={onClose}>取消</button><button type="submit" className="settings-primary" disabled={busy || Boolean(blockedReason) || !name.trim() || name.trim() === originalName}>{busy ? '正在重命名…' : '确认重命名'}</button></footer>
    </form>
  </dialog>;
}
