import { File, FolderSimple } from '@phosphor-icons/react';
import type { ConversationMessage } from '@xhm-design/contracts';

export function TaskScopeLabel({ scope }: { scope: ConversationMessage['taskScope'] }) {
  const label = scope?.type === 'PROJECT' ? '整体项目' : scope?.type === 'PAGE' ? `文件 · ${scope.targetPath}` : '范围未记录';
  return <div className="mb-1.5 flex min-w-0 items-start gap-1 border-b border-current/10 pb-1 text-[11px] leading-4 text-[#746d64]" aria-label={`发起范围：${label}`} title={`发起范围：${label}`}>
    {scope?.type === 'PROJECT' && <FolderSimple className="mt-px shrink-0" size={12} />}
    {scope?.type === 'PAGE' && <File className="mt-px shrink-0" size={12} />}
    {scope?.type === 'PAGE' ? <><span className="shrink-0">文件</span><span className="break-all font-mono">{scope.targetPath}</span></> : <span>{label}</span>}
  </div>;
}
