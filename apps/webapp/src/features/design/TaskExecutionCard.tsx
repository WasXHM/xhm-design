import { useEffect, useState } from 'react';
import type { DesignTask } from '@xhm-design/contracts';

export function TaskExecutionCard({ task, message, connection, lastHeartbeat }: {
  task: DesignTask; message: string; connection: string; lastHeartbeat: number;
}) {
  const [now, setNow] = useState(Date.now());
  const active = ['QUEUED', 'RUNNING', 'VALIDATING', 'COMMITTING'].includes(task.status);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  const latest = task.streamEvents.at(-1);
  const seconds = (date: string) => Math.max(0, Math.floor((now - Date.parse(date)) / 1000));
  const elapsed = Math.max(0, Math.floor(((task.finishedAt ? Date.parse(task.finishedAt) : now) - Date.parse(task.startedAt ?? task.createdAt)) / 1000));
  const age = latest?.lastActivityAt ? seconds(latest.lastActivityAt) : null;
  const labels = { QUEUED: '等待执行', RUNNING: '执行中', VALIDATING: '校验中', COMMITTING: '提交中', SUCCEEDED: '已完成', FAILED: '执行失败', CANCELLED: '已取消', CONFLICT: '版本冲突' };
  const stages = ['准备上下文', '生成文件', '校验变更', '提交版本'];
  const stage = task.status === 'QUEUED' ? 0 : task.status === 'VALIDATING' ? 2 : task.status === 'COMMITTING' ? 3 : task.status === 'SUCCEEDED' ? 4 : latest ? 1 : 0;
  const liveMessage = task.status === 'RUNNING' && latest ? (latest.phase === 'connecting' ? '正在连接模型服务' : latest.phase === 'connected' ? '已连接模型，等待返回' : latest.phase === 'receiving' ? (age !== null && age >= 15 ? '等待模型继续返回' : '正在接收模型结果') : latest.phase === 'completed' ? '模型结果接收完成，正在处理' : '模型接收已停止，正在同步任务结果') : message;
  const failed = ['FAILED', 'CONFLICT'].includes(task.status);
  return <article className="mt-3 min-w-0 rounded-[3px] border border-[#d4cdc2] bg-white text-[12px]" aria-label="AI 任务执行状态">
    <header className="flex items-center justify-between border-b border-[#e5dfd5] px-2.5 py-2">
      <strong className={failed ? 'text-[#9a4038]' : 'text-[#49443e]'}>任务 · {labels[task.status]}</strong>
      <span className="font-mono text-[#938b81]">{elapsed}s · {task.id.slice(0, 8)}</span>
    </header>
    <div className="px-2.5 py-2">
      <ol className="grid grid-cols-2 gap-x-2 gap-y-1.5 border-b border-[#eee9e1] pb-2" aria-label="执行阶段">
        {stages.map((label, index) => <li key={label} className={index === stage && active ? 'font-semibold text-[#9b5047]' : index < stage ? 'text-[#5a705d]' : 'text-[#938b81]'}>
          <span className="mr-1.5 font-mono">{index + 1}.</span>{label}
          <span className="ml-1 text-[10px]">{index < stage ? '完成' : index === stage && active ? '进行中' : ''}</span>
        </li>)}
      </ol>
      <p className="mt-2 whitespace-pre-wrap leading-5">{liveMessage || task.summary || '任务已创建，等待开始执行。'}</p>
      {task.errorCode && <p className="mt-1 break-all font-mono text-[#9a4038]">{task.errorCode}</p>}
      {active && <div className="mt-2 space-y-1 border-t border-[#eee9e1] pt-2 text-[#756d63]">
        <p>{lastHeartbeat && now - lastHeartbeat > 40_000 ? '进度连接未收到心跳，正在查询任务状态' : connection || '正在连接进度通道'}</p>
        {task.status === 'RUNNING' && <p>{latest?.phase === 'completed' ? '模型返回已完成，正在处理结果' : latest?.phase === 'failed' ? '模型接收已停止，正在同步任务结果' : age === null ? '等待模型建立连接' : age >= 15 ? `等待模型响应 · 最近返回 ${age} 秒前` : `模型连接已建立 · 最近返回 ${age} 秒前`}</p>}
      </div>}
      {latest && <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[#756d63]">
        <span>接收 {(latest.receivedBytes / 1024).toFixed(1)} KiB</span>
        <span>输出 {latest.outputCharacters.toLocaleString()} 字符</span>
        <span>{latest.eventCount} 个事件</span>
      </div>}
    </div>
    <details className="border-t border-[#e5dfd5]">
      <summary className="cursor-pointer px-2.5 py-2 text-[#625c54] focus-visible:outline focus-visible:outline-1">模型 SSE 事件 · 最近 {task.streamEvents.length} 条摘要</summary>
      <div className="max-h-48 overflow-auto border-t border-[#eee9e1] bg-[#faf9f5] px-2.5 py-2">
        {!task.streamEvents.length && <p className="text-[#938b81]">尚无模型流事件；旧任务和模拟模型可能不提供此记录。</p>}
        {task.streamEvents.map((event, index) => <div key={`${event.observedAt}-${index}`} className="border-b border-[#eee9e1] py-1.5 last:border-0">
          <div className="flex justify-between gap-2 font-mono text-[10px] text-[#938b81]"><time>{new Date(event.observedAt).toLocaleTimeString('zh-CN', { hour12: false })}</time><span>{(event.receivedBytes / 1024).toFixed(1)} KiB</span></div>
          <p className="break-all font-mono text-[11px] text-[#625c54]">{event.eventType}</p>
        </div>)}
        <p className="mt-2 text-[10px] leading-4 text-[#938b81]">仅记录连接与接收摘要；生成源码保留在服务端。传输字节数不是 Token 用量。</p>
      </div>
    </details>
  </article>;
}
