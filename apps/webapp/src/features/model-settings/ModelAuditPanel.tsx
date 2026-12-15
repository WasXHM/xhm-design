import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowClockwise, CaretDown, DownloadSimple } from '@phosphor-icons/react';
import { modelAuditQuerySchema, modelCallStatusSchema, type ModelAuditQuery, type ModelCall, type ModelCallStatus, type ModelUsageSummary } from '@xhm-design/contracts';
import { getAuditOptions, getModelCall, getModelCalls, getModelUsage, modelCallResponseUrl } from './auditApi.js';

const labels: Record<ModelCallStatus, string> = { RUNNING: '调用中', SUCCEEDED: '调用成功', FAILED: '调用失败', CANCELLED: '已取消', INTERRUPTED: '服务中断', LEGACY: '历史存档' };
const emptyFilters = { providerId: '', modelId: '', status: '', from: '', to: '', projectId: '', conversationId: '' };
const number = (value: number | null) => value === null ? '—' : value.toLocaleString('zh-CN');
const time = (value: string) => new Date(value).toLocaleString('zh-CN', { hour12: false });
const bytes = (value: number) => value < 1024 ? `${value} B` : value < 1024 * 1024 ? `${(value / 1024).toFixed(1)} KiB` : `${(value / 1024 / 1024).toFixed(1)} MiB`;

function Summary({ value }: { value: ModelUsageSummary }) {
  return <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-[#ddd7cd] px-2 py-2 text-[11px] text-[#847b70]" aria-label="全部匹配记录的统计">
    <dl className="flex flex-wrap items-center gap-x-5 gap-y-1">
      {([
        ['调用', value.calls], ['已知总 Token', value.totalTokens], ['输入', value.inputTokens], ['输出', value.outputTokens],
      ] as const).map(([label, total]) => <div className="flex items-baseline gap-2" key={label}>
        <dt>{label}</dt><dd className="font-mono text-[13px] font-semibold tabular-nums text-[#393936]">{number(total)}</dd>
      </div>)}
    </dl>
    <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono tabular-nums">
      <span>成功 {number(value.succeededCalls)}</span><span>失败 {number(value.failedCalls)}</span>
      {([
        ['未上报', value.unknownUsageCalls], ['调用中', value.runningCalls], ['已取消', value.cancelledCalls],
        ['服务中断', value.interruptedCalls], ['历史存档', value.legacyCalls],
      ] as const).filter(([, total]) => total > 0).map(([label, total]) => <span key={label}>{label} {number(total)}</span>)}
    </div>
  </div>;
}

function Pagination({ page, pageSize, total, busy, onChange }: { page: number; pageSize: number; total: number; busy: boolean; onChange: (page: number) => void }) {
  return <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#746d64]">
    <span className="font-mono tabular-nums">共 {number(total)} 条 · {page} / {Math.max(1, Math.ceil(total / pageSize))} 页</span>
    <div className="flex gap-1"><button className="audit-button" type="button" disabled={page <= 1 || busy} onClick={() => onChange(page - 1)}>上一页</button><button className="audit-button" type="button" disabled={page * pageSize >= total || busy} onClick={() => onChange(page + 1)}>下一页</button></div>
  </div>;
}

function CallDetails({ id }: { id: string }) {
  const call = useQuery({ queryKey: ['model-audit', 'detail', id], queryFn: ({ signal }) => getModelCall(id, signal), refetchInterval: query => query.state.data?.status === 'RUNNING' ? 3000 : false });
  if (call.isPending) return <p role="status" className="py-3">正在加载调用详情…</p>;
  if (call.isError) return <p role="alert" className="settings-error">{call.error.message}<button type="button" className="ml-2 underline" onClick={() => void call.refetch()}>重试</button></p>;
  const item = call.data;
  return <div className="space-y-4 py-2">
    <dl className="grid gap-x-6 gap-y-3 text-[12px] md:grid-cols-2">
      {[
        ['调用 ID', item.id], ['Task ID', item.taskId], ['项目 ID', item.projectId], ['会话 ID', item.conversationId],
        ['服务商 Host', item.providerHost ?? '—'], ['请求 Model', item.modelId], ['返回 Model', item.returnedModelId ?? '未返回'],
        ['上游 Request ID', item.upstreamRequestId ?? '未返回'], ['上游 Response ID', item.upstreamResponseId ?? '未返回'],
        ['模型组合 ID', item.modelConfigId ?? '默认配置'], ['开始时间', time(item.startedAt)], ['结束时间', item.finishedAt ? time(item.finishedAt) : '—'],
        ['输入 / 输出 / 总 Token', `${number(item.usage.inputTokens)} / ${number(item.usage.outputTokens)} / ${number(item.usage.totalTokens)}`],
        ['缓存命中 / 缓存写入 / 推理 Token', `${number(item.usage.cachedInputTokens)} / ${number(item.usage.cacheWriteTokens)} / ${number(item.usage.reasoningOutputTokens)}`],
        ['总量来源', item.usage.totalTokensSource === 'reported' ? '服务商返回' : item.usage.totalTokensSource === 'calculated' ? '输入与输出相加' : '未上报'],
      ].map(([label, value]) => <div key={label}><dt className="mb-1 text-[#847b70]">{label}</dt><dd className="break-all font-mono text-[#504b45]">{value}</dd></div>)}
    </dl>
    {item.errorCode && <p className="settings-error" role="note">{item.errorCode} · {item.errorMessage}</p>}
    {item.status === 'LEGACY' && <p className="settings-help">此记录从已有响应存档迁入；用量以正文可恢复的数据为准，原调用结果与耗时未确认。可下载正文核对。</p>}
    {item.response ? <div className="border-t border-[#ded7ce] pt-3 text-[12px] leading-6">
      <a className="inline-flex items-center gap-1 underline" href={modelCallResponseUrl(id)}><DownloadSimple size={15} /> 下载响应正文 · {bytes(item.response.byteSize)}</a>
      <p className="text-[#847b70]">{item.response.truncated ? '已截断' : item.response.complete ? '完整响应' : '读取中断，仅保留已接收内容'}{item.response.redacted ? ' · 已脱敏' : ''} · 压缩后 {bytes(item.response.storedByteSize)}</p>
      <p className="break-all font-mono text-[11px] text-[#847b70]">SHA-256：{item.response.bodyHash}</p>
    </div> : <p className="settings-help">{item.status === 'RUNNING' ? '调用尚未结束，响应存档可能仍在保存。' : !item.captureEnabled ? '此调用未开启正文存档，日志与用量仍会保存。' : '此调用没有响应存档；可能在收到响应前失败，或正文存储失败。'}</p>}
  </div>;
}

function CallRow({ item, expanded, onExpand, onConversation }: { item: ModelCall; expanded: boolean; onExpand: () => void; onConversation: () => void }) {
  return <Fragment>
    <tr>
      <td className="whitespace-nowrap">{time(item.startedAt)}<br /><span className="text-[#91887d]">{item.durationMs === null ? '—' : `${number(item.durationMs)} ms`}</span></td>
      <td><p className="max-w-48 truncate" title={item.providerName}>{item.providerName}</p><p className="max-w-48 truncate font-mono text-[#847b70]" title={item.modelId}>{item.modelId}</p></td>
      <td><p className="max-w-40 truncate" title={item.projectName}>{item.projectName}</p><button className="font-mono text-[#847b70] underline" type="button" title={`筛选会话 ${item.conversationId}`} onClick={onConversation}>{item.conversationId.slice(0, 8)}</button></td>
      <td><span className={['FAILED', 'INTERRUPTED'].includes(item.status) ? 'text-[#9a4038]' : item.status === 'SUCCEEDED' ? 'text-[#54715f]' : 'text-[#847b70]'}>{labels[item.status]}</span><p className="text-[#91887d]">{item.httpStatus === null ? '—' : `HTTP ${item.httpStatus}`}</p></td>
      <td className="text-right font-mono"><p>{number(item.usage.totalTokens)}</p><p className="whitespace-nowrap text-[10px] text-[#847b70]">{number(item.usage.inputTokens)} / {number(item.usage.outputTokens)}</p></td>
      <td className="whitespace-nowrap"><button className="underline" type="button" aria-expanded={expanded} onClick={onExpand}>{expanded ? '收起' : '详情'}</button>{item.responseId && <a className="ml-3 inline-flex items-center gap-1 text-[#8f4038] underline" href={modelCallResponseUrl(item.id)}><DownloadSimple size={12} />正文</a>}</td>
    </tr>
    {expanded && <tr className="bg-[#f5f2ec]"><td colSpan={6}><CallDetails id={item.id} /></td></tr>}
  </Fragment>;
}

export function ModelAuditPanel() {
  const client = useQueryClient();
  const [view, setView] = useState<'calls' | 'usage'>('calls');
  const [draft, setDraft] = useState(emptyFilters);
  const [query, setQuery] = useState<ModelAuditQuery>({ page: 1, pageSize: 20 });
  const [validationError, setValidationError] = useState('');
  const [expanded, setExpanded] = useState<string>();
  const [moreFilters, setMoreFilters] = useState(false);
  const results = useRef<HTMLDivElement>(null);
  const extraFilterCount = Number(Boolean(query.projectId)) + Number(Boolean(query.conversationId));
  useEffect(() => { results.current?.scrollTo({ top: 0 }); }, [query, view]);
  const options = useQuery({ queryKey: ['model-audit', 'options'], queryFn: ({ signal }) => getAuditOptions(signal), staleTime: 30_000 });
  const calls = useQuery({ queryKey: ['model-audit', 'calls', query], queryFn: ({ signal }) => getModelCalls(query, signal), enabled: view === 'calls', refetchInterval: 15_000 });
  const usage = useQuery({ queryKey: ['model-audit', 'usage', query], queryFn: ({ signal }) => getModelUsage(query, signal), enabled: view === 'usage', refetchInterval: 15_000 });
  const active = view === 'calls' ? calls : usage;
  function apply(event: FormEvent) {
    event.preventDefault();
    const values: Record<string, string | number> = { page: 1, pageSize: 20 };
    for (const [key, value] of Object.entries(draft)) if (value.trim()) values[key] = value.trim();
    if (draft.from) values.from = new Date(`${draft.from}T00:00:00`).toISOString();
    if (draft.to) { const end = new Date(`${draft.to}T00:00:00`); end.setDate(end.getDate() + 1); values.to = end.toISOString(); }
    const parsed = modelAuditQuerySchema.safeParse(values);
    if (!parsed.success) { setValidationError('请检查日期范围及项目、会话 ID（需为完整 UUID）。'); return; }
    setValidationError(''); setExpanded(undefined); setQuery(parsed.data);
  }
  function reset() { setDraft(emptyFilters); setQuery({ page: 1, pageSize: 20 }); setValidationError(''); setExpanded(undefined); setMoreFilters(false); }
  return <section className="model-audit flex min-h-0 min-w-0 flex-1 flex-col" aria-label="模型调用日志与用量">
    <h2 className="sr-only">调用日志与用量</h2>
    <form onSubmit={apply} className="shrink-0 border-b border-[#d8d1c6] py-2">
      <div className="audit-filter-row">
        <label className="settings-field">服务商<select className="settings-input" value={draft.providerId} onChange={e => setDraft({ ...draft, providerId: e.target.value })}><option value="">全部服务商</option>{options.data?.providers.map(p => <option key={p.id ?? 'default'} value={p.id ?? 'default'}>{p.id ? p.name : '默认 / 历史服务商'}</option>)}</select></label>
        <label className="settings-field">模型<select className="settings-input" value={draft.modelId} onChange={e => setDraft({ ...draft, modelId: e.target.value })}><option value="">全部模型</option>{options.data?.models.map(m => <option key={m.modelId} value={m.modelId}>{m.name} · {m.modelId}</option>)}</select></label>
        <label className="settings-field">调用状态<select className="settings-input" value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value })}><option value="">全部状态</option>{modelCallStatusSchema.options.map(status => <option key={status} value={status}>{labels[status]}</option>)}</select></label>
        <label className="settings-field">开始日期<input className="settings-input" type="date" value={draft.from} onChange={e => setDraft({ ...draft, from: e.target.value })} /></label>
        <label className="settings-field">结束日期（含当天）<input className="settings-input" type="date" min={draft.from || undefined} value={draft.to} onChange={e => setDraft({ ...draft, to: e.target.value })} /></label>
        <div className="flex items-center gap-1">
          <button className="settings-primary" type="submit">查询</button><button className="audit-button" type="button" onClick={reset}>重置</button>
          <button className={`audit-button whitespace-nowrap ${extraFilterCount ? 'text-[#8f4038]' : ''}`} type="button" aria-expanded={moreFilters} aria-controls="audit-extra-filters" onClick={() => setMoreFilters(!moreFilters)}>
            {moreFilters ? '收起筛选' : '更多筛选'}{extraFilterCount > 0 && <span className="font-mono">{extraFilterCount}</span>}<CaretDown size={11} className={moreFilters ? 'rotate-180' : ''} />
          </button>
        </div>
      </div>
      <div id="audit-extra-filters" hidden={!moreFilters}>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <label className="settings-field">项目 ID<input className="settings-input font-mono" placeholder="全部项目" value={draft.projectId} onChange={e => setDraft({ ...draft, projectId: e.target.value })} /></label>
          <label className="settings-field">会话 ID<input className="settings-input font-mono" placeholder="全部会话" value={draft.conversationId} onChange={e => setDraft({ ...draft, conversationId: e.target.value })} /></label>
        </div>
      </div>
      {validationError && <p className="mt-2 text-[11px] text-[#9a4038]" role="alert">{validationError}</p>}
      {options.isError && <p className="mt-2 text-[11px] text-[#9a4038]" role="alert">筛选选项加载失败。<button type="button" className="underline" onClick={() => void options.refetch()}>重试</button></p>}
    </form>
    {active.data && <Summary value={active.data.summary} />}
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#ddd7cd]">
      <div className="flex gap-1">
        {([['calls', '逐次调用日志'], ['usage', '按模型汇总']] as const).map(([key, label]) => <button className={`settings-tab ${view === key ? 'settings-tab-active' : ''}`} type="button" key={key} aria-pressed={view === key} onClick={() => { setView(key); setQuery({ ...query, page: 1 }); setExpanded(undefined); }}>{label}</button>)}
      </div>
      <button className="audit-button" type="button" disabled={active.isFetching} onClick={() => void client.invalidateQueries({ queryKey: ['model-audit'] })}><ArrowClockwise size={12} className={active.isFetching ? 'animate-spin' : ''} />刷新</button>
    </div>
    <div ref={results} className="audit-results min-h-0 flex-1 overflow-auto bg-[#faf9f5]" role="region" aria-label={view === 'calls' ? '调用日志查询结果' : '模型用量查询结果'} tabIndex={0}>
    {active.isPending && <div role="status" className="divide-y divide-[#e5dfd5]" aria-label="正在加载调用记录"><span className="sr-only">正在加载调用记录…</span>{[0, 1, 2, 3, 4].map(row => <div key={row} className="grid grid-cols-4 gap-6 px-2 py-4" aria-hidden="true">{[0, 1, 2, 3].map(column => <div key={column} className="skeleton h-3 rounded-[2px]" />)}</div>)}</div>}
    {active.isError && <p className="settings-error m-2" role="alert">{active.error.message}<button className="ml-2 underline" type="button" onClick={() => void active.refetch()}>重试</button></p>}
    {active.data?.total === 0 && <div className="grid h-full min-h-40 place-items-center p-5 text-center text-[12px] text-[#847b70]">暂无符合条件的调用记录。执行设计任务后，可在这里查看日志与用量。</div>}
    {view === 'calls' && calls.data && calls.data.total > 0 && <table className="audit-table"><caption className="sr-only">逐次模型 API 调用日志</caption><thead><tr><th>调用时间 / 耗时</th><th>服务商 / 模型</th><th>项目 / 会话</th><th>结果</th><th className="text-right">总 Token <span className="font-normal">（输入 / 输出）</span></th><th>记录</th></tr></thead><tbody>
      {calls.data.items.map(item => <CallRow key={item.id} item={item} expanded={expanded === item.id} onExpand={() => setExpanded(expanded === item.id ? undefined : item.id)} onConversation={() => { setDraft({ ...draft, conversationId: item.conversationId }); setQuery({ ...query, page: 1, conversationId: item.conversationId }); setExpanded(undefined); setValidationError(''); setMoreFilters(true); }} />)}
    </tbody></table>}
    {view === 'usage' && usage.data && usage.data.total > 0 && <table className="audit-table"><caption className="sr-only">各服务商及模型的 Token 用量汇总</caption><thead><tr><th>服务商 / 模型</th><th>次数 / 成功 / 失败</th><th>输入</th><th>输出</th><th>总 Token</th><th>缓存命中 / 写入 / 推理</th><th>未上报总量</th></tr></thead><tbody>
      {usage.data.items.map(item => <tr key={JSON.stringify([item.providerId, item.providerType, item.providerHost, item.modelId])}><td><p>{item.providerName}</p><p className="max-w-60 truncate font-mono text-[#847b70]" title={item.modelId}>{item.modelId}</p><p className="max-w-60 truncate text-[10px] text-[#91887d]" title={item.providerHost ?? ''}>{item.providerHost}</p></td><td>{number(item.calls)} / {number(item.succeededCalls)} / {number(item.failedCalls)}</td><td>{number(item.inputTokens)}</td><td>{number(item.outputTokens)}</td><td className="font-semibold">{number(item.totalTokens)}</td><td>{number(item.cachedInputTokens)} / {number(item.cacheWriteTokens)} / {number(item.reasoningOutputTokens)}</td><td>{number(item.unknownUsageCalls)}</td></tr>)}
    </tbody></table>}
    </div>
    <footer className="shrink-0 border-t border-[#d8d1c6] py-1.5 text-[11px] text-[#847b70]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>统计覆盖全部匹配记录 · 未上报用量为“—”</span>
        {active.data && <Pagination page={query.page} pageSize={query.pageSize} total={active.data.total} busy={active.isFetching} onChange={page => { setQuery({ ...query, page }); setExpanded(undefined); }} />}
      </div>
      <details className="mt-1">
        <summary className="w-fit cursor-pointer">统计口径与记录保留</summary>
        <div className="mt-1 space-y-1 leading-5">
          {active.data && <p className="font-mono tabular-nums">缓存命中 {number(active.data.summary.cachedInputTokens)} · 缓存写入 {number(active.data.summary.cacheWriteTokens)} · 推理 {number(active.data.summary.reasoningOutputTokens)}</p>}
          <p>缓存命中、缓存写入与推理 Token 为明细，不重复计入总量。调用成功表示模型返回内容通过协议校验，项目文件提交结果以设计任务为准。</p>
          <p>日志保留调用时的名称与 Host，删除配置或项目后仍可查阅。统计仅汇总已收到的用量，取消、超时或连接中断仍可能产生服务商费用。</p>
        </div>
      </details>
    </footer>
  </section>;
}
