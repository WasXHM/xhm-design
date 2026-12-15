import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ChatsCircle,
  ClockCounterClockwise,
  Code,
  Desktop,
  DownloadSimple,
  Eye,
  File,
  FileCss,
  FileHtml,
  FileJs,
  FolderSimple,
  PaperPlaneTilt,
  PencilSimple,
  Plus,
  SlidersHorizontal,
  StopCircle,
  Trash,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { modelStreamProgressSchema, type DesignTask, type DesignTaskStatus } from '@xhm-design/contracts';
import { TaskExecutionCard } from '../features/design/TaskExecutionCard.js';
import { Link, useParams } from 'react-router-dom';
import { z } from 'zod';
import { SourceEditor } from '../features/files/SourceEditor.js';
import { RenameFileDialog } from '../features/files/RenameFileDialog.js';
import { TaskScopeLabel } from '../features/design/TaskScopeLabel.js';
import {
  cancelDesignTask,
  createDesignTask,
  designTaskEventsUrl,
  getDesignTask,
  getModelStatus,
  listDesignMessages,
  parseTaskStreamPayload,
} from '../features/design/api.js';
import {
  commitFiles,
  createPreview,
  exportUrl,
  getProject,
  listRevisions,
  readFile,
  renameFile,
  restoreRevision,
} from '../features/projects/api.js';
import { PreviewFrame } from '../features/preview/PreviewFrame.js';
import { ViewportControls } from '../features/preview/ViewportControls.js';
import { useProjectViewport } from '../features/preview/useProjectViewport.js';
import { viewportWidths } from '../features/preview/viewport.js';
import { ModelSettingsDialog } from '../features/model-settings/ModelSettingsDialog.js';
import { getModelSettings, getProjectModelSelection, modelSettingsQueryKey, saveProjectModelSelection } from '../features/model-settings/api.js';
import { ApiError } from '../lib/api.js';

type DesignTab = 'preview' | 'code';
const terminalTaskStatuses = new Set<DesignTaskStatus>(['SUCCEEDED', 'FAILED', 'CANCELLED', 'CONFLICT']);

function isTaskActive(status: DesignTaskStatus | undefined) {
  return Boolean(status && !terminalTaskStatuses.has(status));
}

function taskStatusLabel(status: DesignTaskStatus | undefined) {
  const labels: Partial<Record<DesignTaskStatus, string>> = {
    QUEUED: '等待执行',
    RUNNING: '正在生成',
    VALIDATING: '正在校验',
    COMMITTING: '正在提交',
    SUCCEEDED: '已完成',
    FAILED: '执行失败',
    CANCELLED: '已取消',
    CONFLICT: '版本冲突',
  };
  return status ? labels[status] ?? status : '待命';
}

function fileIcon(path: string) {
  if (path.toLowerCase().endsWith('.html')) return <FileHtml size={15} />;
  if (path.endsWith('.css')) return <FileCss size={15} />;
  if (path.endsWith('.js')) return <FileJs size={15} />;
  return <File size={15} />;
}

function starterContent(path: string) {
  if (path.toLowerCase().endsWith('.html')) return '<!doctype html>\n<html lang="zh-CN">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1" />\n    <title>新页面</title>\n  </head>\n  <body>\n    <main>开始设计</main>\n  </body>\n</html>\n';
  if (path.endsWith('.css')) return ':root {\n  color-scheme: light;\n}\n';
  if (path.endsWith('.js')) return "'use strict';\n";
  return '{}\n';
}

function formatRevisionDate(value: string) {
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    .format(new Date(value));
}

export function ProjectWorkbenchPage() {
  const { projectId = '' } = useParams();
  return <ProjectWorkbench key={projectId} projectId={projectId} />;
}

function ProjectWorkbench({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const [selectedPath, setSelectedPath] = useState<string>();
  const [tab, setTab] = useState<DesignTab>('preview');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [newFileOpen, setNewFileOpen] = useState(false);
  const [newPath, setNewPath] = useState('');
  const [renamePath, setRenamePath] = useState<string>();
  const [editorDirty, setEditorDirty] = useState(false);
  const [fileNotice, setFileNotice] = useState('');
  const [instruction, setInstruction] = useState('');
  const [taskScope, setTaskScope] = useState<'PAGE' | 'PROJECT'>('PAGE');
  const [activeTaskId, setActiveTaskId] = useState<string>();
  const [taskProgress, setTaskProgress] = useState('');
  const [streamNotice, setStreamNotice] = useState('');
  const [lastHeartbeat, setLastHeartbeat] = useState(0);
  const [modelSettingsOpen, setModelSettingsOpen] = useState(false);
  const [emptyProviderId, setEmptyProviderId] = useState<string>();
  const handledTerminalTask = useRef<string>();

  const validProjectId = z.string().uuid().safeParse(projectId).success;
  const projectKey = ['project', projectId];
  const project = useQuery({
    queryKey: projectKey,
    queryFn: ({ signal }) => getProject(projectId, signal),
    enabled: validProjectId,
  });
  const layout = useProjectViewport(projectId, project.data);
  const activePath = useMemo(() => {
    if (!project.data) return undefined;
    if (selectedPath && project.data.files.some(file => file.path === selectedPath)) return selectedPath;
    return project.data.files.find(file => file.path.toLowerCase().endsWith('.html'))?.path ?? project.data.files[0]?.path;
  }, [project.data, selectedPath]);
  const activeIsPage = activePath?.toLowerCase().endsWith('.html') ?? false;
  const targetPage = activeIsPage
    ? activePath
    : project.data?.files.find(projectFile => projectFile.path.toLowerCase().endsWith('.html'))?.path;

  const file = useQuery({
    queryKey: ['file', projectId, activePath, project.data?.currentRevisionId],
    queryFn: ({ signal }) => readFile(projectId, activePath!, signal),
    enabled: Boolean(activePath && project.data),
  });
  const preview = useQuery({
    queryKey: ['preview', projectId, project.data?.currentRevisionId, activePath],
    queryFn: ({ signal }) => createPreview(projectId, project.data!.currentRevisionId, activePath!, signal),
    enabled: Boolean(project.data && activePath && activeIsPage && tab === 'preview'),
    staleTime: 4 * 60 * 1000,
  });
  const revisions = useQuery({
    queryKey: ['revisions', projectId],
    queryFn: ({ signal }) => listRevisions(projectId, signal),
    enabled: historyOpen && Boolean(project.data),
  });
  const modelStatus = useQuery({
    queryKey: ['model-status'],
    queryFn: ({ signal }) => getModelStatus(signal),
    enabled: validProjectId,
    staleTime: 60_000,
  });
  const modelSettings = useQuery({
    queryKey: modelSettingsQueryKey,
    queryFn: ({ signal }) => getModelSettings(signal),
    enabled: validProjectId,
  });
  const modelSelection = useQuery({
    queryKey: ['model-selection', projectId],
    queryFn: ({ signal }) => getProjectModelSelection(projectId, signal),
    enabled: validProjectId,
  });
  const selectModel = useMutation({
    mutationFn: (configId: string | null) => saveProjectModelSelection(projectId, configId),
    onSuccess: result => {
      queryClient.setQueryData(['model-selection', projectId], result);
      setEmptyProviderId(undefined);
    },
  });
  const selectedConfig = modelSettings.data?.configs.find(config => config.id === modelSelection.data?.modelConfigId);
  const selectionMissing = Boolean(modelSelection.data?.modelConfigId && !selectedConfig);
  const selectedProviderId = emptyProviderId ?? selectedConfig?.providerId ?? '';
  const availableConfigs = modelSettings.data?.configs.filter(config => config.providerId === selectedProviderId) ?? [];
  const activeConfig = availableConfigs.find(config => config.id === selectedConfig?.id);
  const modelReady = modelSettings.isSuccess && modelSelection.isSuccess && !selectionMissing && !selectModel.isPending && (selectedProviderId
    ? Boolean(activeConfig && modelSettings.data.providers.find(provider => provider.id === selectedProviderId)?.hasApiKey)
    : modelStatus.data?.configured === true);
  const messages = useQuery({
    queryKey: ['design-messages', projectId],
    queryFn: ({ signal }) => listDesignMessages(projectId, signal),
    enabled: validProjectId,
  });
  const previousTaskId = useMemo(() => (
    [...(messages.data?.items ?? [])].reverse().find(message => message.taskId)?.taskId ?? undefined
  ), [messages.data]);
  const observedTaskId = activeTaskId ?? previousTaskId;
  const task = useQuery({
    queryKey: ['design-task', observedTaskId],
    queryFn: ({ signal }) => getDesignTask(observedTaskId!, signal),
    enabled: Boolean(observedTaskId),
    refetchInterval: query => isTaskActive(query.state.data?.status) ? 1_500 : false,
  });
  const observedTaskStatus = task.data?.status;

  const refreshProjectState = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['project', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['file', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['preview', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['revisions', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['projects'] }),
    ]);
  }, [projectId, queryClient]);

  const save = useMutation({
    mutationFn: (content: string) => commitFiles(projectId, {
      baseRevisionId: project.data!.currentRevisionId,
      summary: `保存 ${activePath}`,
      operations: [{ type: 'upsert', path: activePath!, content }],
    }),
    onSuccess: refreshProjectState,
  });
  const createFile = useMutation({
    mutationFn: (path: string) => commitFiles(projectId, {
      baseRevisionId: project.data!.currentRevisionId,
      summary: `创建 ${path}`,
      createCheckpoint: true,
      operations: [{ type: 'upsert', path, content: starterContent(path) }],
    }),
    onSuccess: async (_result, path) => {
      setNewPath('');
      setNewFileOpen(false);
      setSelectedPath(path);
      await refreshProjectState();
    },
  });
  const removeFile = useMutation({
    mutationFn: (path: string) => commitFiles(projectId, {
      baseRevisionId: project.data!.currentRevisionId,
      summary: `删除 ${path}`,
      createCheckpoint: true,
      operations: [{ type: 'delete', path }],
    }),
    onSuccess: async () => {
      setSelectedPath(undefined);
      await refreshProjectState();
    },
  });
  const restore = useMutation({
    mutationFn: (revisionId: string) => restoreRevision(projectId, revisionId, project.data!.currentRevisionId),
    onSuccess: refreshProjectState,
  });
  const rename = useMutation({
    mutationFn: ({ path, name }: { path: string; name: string }) => renameFile(projectId, {
      baseRevisionId: project.data!.currentRevisionId, path, name,
    }),
    onSuccess: async (result, input) => {
      queryClient.setQueryData<NonNullable<typeof project.data>>(['project', projectId], current => current && ({
        ...current,
        currentRevisionId: result.revisionId,
        revisionNumber: result.revisionNumber,
        files: current.files.map(item => item.path === input.path ? { ...item, path: result.path, lastRevisionId: result.revisionId } : item)
          .sort((a, b) => a.path.localeCompare(b.path)),
      }));
      setSelectedPath(result.path);
      setRenamePath(undefined);
      setFileNotice(`已重命名为 ${result.path}`);
      save.reset();
      await refreshProjectState();
    },
    onError: async error => {
      if (error instanceof ApiError && ['REVISION_CONFLICT', 'FILE_NOT_FOUND', 'FILE_ALREADY_EXISTS'].includes(error.code)) await refreshProjectState();
    },
  });
  const startTask = useMutation({
    mutationFn: () => createDesignTask(projectId, {
      modelConfigId: activeConfig?.id ?? null,
      baseRevisionId: project.data!.currentRevisionId,
      instruction: instruction.trim(),
      scope: taskScope === 'PAGE'
        ? { type: 'PAGE', targetPath: targetPage! }
        : { type: 'PROJECT' },
    }),
    onSuccess: async result => {
      setInstruction('');
      setActiveTaskId(result.taskId);
      setTaskProgress('任务已进入执行队列');
      setStreamNotice('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['design-task', result.taskId] }),
        queryClient.invalidateQueries({ queryKey: ['design-messages', projectId] }),
      ]);
    },
  });
  const cancelTask = useMutation({
    mutationFn: () => cancelDesignTask(observedTaskId!),
    onSuccess: result => {
      queryClient.setQueryData(['design-task', result.id], result);
      setTaskProgress('正在请求取消任务');
    },
  });

  useEffect(() => {
    if (!observedTaskId || (observedTaskStatus && terminalTaskStatuses.has(observedTaskStatus))) return;
    const source = new EventSource(designTaskEventsUrl(observedTaskId));
    setStreamNotice('正在连接进度通道');
    setLastHeartbeat(0);
    source.onopen = () => { setStreamNotice('进度连接正常'); setLastHeartbeat(Date.now()); };
    source.addEventListener('task.heartbeat', () => { setStreamNotice('进度连接正常'); setLastHeartbeat(Date.now()); });
    source.addEventListener('task.model-stream', (event: MessageEvent<string>) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.taskId !== observedTaskId) return;
        const progress = modelStreamProgressSchema.parse(payload.progress);
        queryClient.setQueryData<DesignTask>(['design-task', observedTaskId], current => {
          if (!current || (current.streamEvents.at(-1)?.observedAt ?? '') >= progress.observedAt) return current;
          return { ...current, streamEvents: [...current.streamEvents, progress].slice(-40) };
        });
      } catch { setStreamNotice('进度事件无法解析，正在查询任务状态'); }
    });
    const onProgress = (event: MessageEvent<string>) => {
      try {
        const payload = parseTaskStreamPayload(event.data);
        if (payload.message) setTaskProgress(payload.message);
      } catch {
        setStreamNotice('收到无法识别的进度事件，已切换到状态查询');
      }
    };
    const onStatus = (event: MessageEvent<string>) => {
      try {
        const payload = parseTaskStreamPayload(event.data);
        if (payload.status) setTaskProgress(taskStatusLabel(payload.status as DesignTaskStatus));
      } catch {
        // The authoritative task query continues polling if an event is malformed.
      }
      void queryClient.invalidateQueries({ queryKey: ['design-task', observedTaskId] });
    };
    const onTerminal = (event: MessageEvent<string>) => {
      try {
        const payload = parseTaskStreamPayload(event.data);
        setTaskProgress(payload.message ?? payload.summary ?? taskStatusLabel(payload.status as DesignTaskStatus));
      } catch {
        setTaskProgress('任务已结束，正在同步最终状态');
      }
      source.close();
      setStreamNotice('');
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['design-task', observedTaskId] }),
        queryClient.invalidateQueries({ queryKey: ['design-messages', projectId] }),
      ]);
    };
    source.addEventListener('task.progress', onProgress as EventListener);
    source.addEventListener('task.status', onStatus as EventListener);
    for (const eventName of ['task.completed', 'task.failed', 'task.conflict', 'task.cancelled']) {
      source.addEventListener(eventName, onTerminal as EventListener);
    }
    source.onerror = () => setStreamNotice('实时连接中断，正在通过状态查询恢复');
    return () => source.close();
  }, [observedTaskId, observedTaskStatus, projectId, queryClient]);

  useEffect(() => {
    if (!task.data || !terminalTaskStatuses.has(task.data.status) || handledTerminalTask.current === task.data.id) return;
    handledTerminalTask.current = task.data.id;
    setStreamNotice('');
    setTaskProgress(task.data.summary ?? taskStatusLabel(task.data.status));
    void Promise.all([
      refreshProjectState(),
      queryClient.invalidateQueries({ queryKey: ['design-messages', projectId] }),
    ]);
  }, [projectId, queryClient, refreshProjectState, task.data]);

  function submitNewFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const path = newPath.trim();
    if (path) createFile.mutate(path);
  }

  function askRemove(path: string) {
    if (window.confirm(`确认删除 ${path}？可通过历史检查点恢复。`)) removeFile.mutate(path);
  }

  function submitDesignTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (modelReady && !isTaskActive(task.data?.status) && !startTask.isPending && instruction.trim() && (taskScope === 'PROJECT' || targetPage)) startTask.mutate();
  }

  if (!validProjectId) return <WorkbenchError message="项目地址无效。" />;
  if (project.isPending) return <WorkbenchLoading />;
  if (project.isError) return <WorkbenchError message={project.error.message} />;

  const renameBlockedReason = editorDirty ? '代码中有未保存的修改，请取消并保存后再重命名。'
    : save.isPending || createFile.isPending || removeFile.isPending || restore.isPending ? '文件正在更新，请完成后再重命名。'
    : startTask.isPending || isTaskActive(task.data?.status) ? 'AI 任务正在处理文件，请完成后再重命名。' : undefined;

  return (
    <>
      {renamePath && <RenameFileDialog key={renamePath} path={renamePath} busy={rename.isPending} blockedReason={renameBlockedReason}
        error={rename.error} onClose={() => setRenamePath(undefined)} onRename={name => rename.mutate({ path: renamePath, name })} />}
      {modelSettingsOpen && <ModelSettingsDialog onClose={() => setModelSettingsOpen(false)} onUse={async config => {
        await selectModel.mutateAsync(config.id);
        setModelSettingsOpen(false);
      }} />}
      <div className="grid min-h-[calc(100dvh-2.5rem)] place-items-center px-6 text-center lg:hidden">
        <div className="max-w-md">
          <Desktop className="mx-auto mb-5 text-[#8b8379]" size={38} weight="thin" />
          <h1 className="text-2xl font-semibold tracking-[-0.04em]">工作台需要更宽的窗口</h1>
          <p className="mt-3 text-sm leading-7 text-[#746d64]">MVP 优先保证桌面端完整编辑体验。请将浏览器窗口扩展到至少 1024px。</p>
          <Link className="mt-6 inline-flex items-center gap-2 border-b border-[#2b2925] pb-1 text-sm" to="/projects"><ArrowLeft size={15} /> 返回项目列表</Link>
        </div>
      </div>

      <section className="hidden h-[calc(100dvh-2.5rem)] min-h-[620px] grid-rows-[40px_minmax(0,1fr)_22px] overflow-hidden bg-[#f5f2eb] lg:grid">
        <header className="flex items-center justify-between border-b border-[#d6d0c5] bg-[#faf9f5] px-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link className="icon-button" to="/projects" title="返回项目列表"><ArrowLeft size={16} /></Link>
            <span className="h-5 w-px bg-[#d8d2c8]" />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold tracking-[-0.015em]">{project.data.name}</h1>
              <p className="font-mono text-[10px] text-[#8a8379]">revision {project.data.revisionNumber}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button className="toolbar-button" onClick={() => setHistoryOpen(true)} type="button">
              <ClockCounterClockwise size={15} /> 历史
            </button>
            <a className="toolbar-button" href={exportUrl(projectId, project.data.currentRevisionId)}>
              <DownloadSimple size={15} /> 导出 ZIP
            </a>
          </div>
        </header>

        <div className="grid min-h-0 grid-cols-[176px_minmax(0,1fr)_304px] xl:grid-cols-[192px_minmax(0,1fr)_336px]">
          <aside className="col-start-1 row-start-1 grid min-h-0 grid-rows-[34px_minmax(0,1fr)_auto] border-r border-[#d6d0c5] bg-[#f9f7f2]">
            <div className="flex items-center justify-between border-b border-[#e0dbd1] px-3">
              <span className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.08em] text-[#665f57]"><FolderSimple size={14} /> 文件</span>
              <button className="icon-button !size-7" onClick={() => setNewFileOpen(value => !value)} title="新建文件" type="button"><Plus size={14} /></button>
            </div>
            <div className="overflow-auto py-1">
              {project.data.files.map(projectFile => (
                <div className="group/file flex items-center px-1.5" key={projectFile.path}>
                  <button
                    className={`flex min-w-0 flex-1 items-center gap-2 rounded-[3px] px-2 py-1.5 text-left text-[12px] transition-colors ${activePath === projectFile.path ? 'bg-[#e8e2d8] font-medium text-[#2c2b28]' : 'text-[#6f685f] hover:bg-[#efebe3]'}`}
                    onClick={() => { setFileNotice(''); setSelectedPath(projectFile.path); }}
                    title={projectFile.path}
                    type="button"
                  >
                    <span className={projectFile.path.toLowerCase().endsWith('.html') ? 'text-[#a4493f]' : 'text-[#777068]'}>{fileIcon(projectFile.path)}</span>
                    <span className="truncate">{projectFile.path}</span>
                  </button>
                  <button className="grid size-6 shrink-0 place-items-center rounded-[3px] text-[#746d64] opacity-0 hover:bg-[#e8e2d8] group-hover/file:opacity-100 group-focus-within/file:opacity-100" onClick={() => { rename.reset(); setFileNotice(''); setRenamePath(projectFile.path); }} title={`重命名 ${projectFile.path}`} aria-label={`重命名 ${projectFile.path}`} type="button"><PencilSimple size={13} /></button>
                  <button className="grid size-6 shrink-0 place-items-center rounded-[3px] text-[#8e4941] opacity-0 hover:bg-[#eadbd6] group-hover/file:opacity-100 group-focus-within/file:opacity-100" onClick={() => askRemove(projectFile.path)} title={`删除 ${projectFile.path}`} aria-label={`删除 ${projectFile.path}`} type="button"><Trash size={13} /></button>
                </div>
              ))}
            </div>
            {newFileOpen && (
              <form className="border-t border-[#ddd7cd] bg-[#f2eee7] p-2" onSubmit={submitNewFile}>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#716960]" htmlFor="new-file-path">项目内相对路径</label>
                <input
                  className="w-full rounded-[3px] border border-[#c9c2b7] bg-white px-2 py-1.5 font-mono text-[12px] outline-none focus:border-[#a4493f]"
                  id="new-file-path"
                  onChange={event => setNewPath(event.target.value)}
                  placeholder="pages/login.html"
                  value={newPath}
                />
                <button className="mt-2 w-full rounded-[3px] bg-[#393936] py-1.5 text-[12px] font-medium text-white active:scale-[0.98] disabled:opacity-40" disabled={!newPath.trim() || createFile.isPending} type="submit">创建文件</button>
                {createFile.isError && <p className="mt-1.5 text-[12px] leading-4 text-[#9a4038]">{createFile.error.message}</p>}
              </form>
            )}
          </aside>

          <aside className="col-start-3 row-start-1 grid min-h-0 grid-rows-[34px_minmax(0,1fr)_auto] border-l border-[#d6d0c5] bg-[#faf9f5]">
            <div className="flex items-center justify-between border-b border-[#e0dbd1] px-3">
              <span className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.08em] text-[#665f57]"><ChatsCircle size={14} /> AI 任务</span>
              <div className="flex min-w-0 items-center gap-1.5">
                <select className="model-select max-w-[170px]" aria-label="选择服务商" value={selectedProviderId}
                  disabled={modelSettings.isPending || modelSelection.isPending || selectModel.isPending || isTaskActive(task.data?.status) || startTask.isPending}
                  onChange={event => {
                    const providerId = event.target.value;
                    selectModel.reset();
                    if (!providerId) { selectModel.mutate(null); return; }
                    const firstConfig = modelSettings.data?.configs.find(config => config.providerId === providerId);
                    if (firstConfig) selectModel.mutate(firstConfig.id);
                    else setEmptyProviderId(providerId);
                  }}>
                  <option value="">{modelSettings.isPending ? '加载服务商…' : selectionMissing ? '所选组合已失效' : `默认服务商 · ${modelStatus.data?.providerType ?? '—'}`}</option>
                  {modelSettings.data?.providers.map(provider => <option key={provider.id} value={provider.id}>{provider.name}</option>)}
                </select>
                <button className="icon-button !size-6" title="管理 AI 模型配置" aria-label="管理 AI 模型配置" type="button" onClick={() => setModelSettingsOpen(true)}><SlidersHorizontal size={14} /></button>
              </div>
            </div>
            <div className="overflow-auto px-2.5 py-3" aria-live="polite">
              {messages.isPending && <PaneSkeleton compact />}
              {messages.isError && <p className="rounded-[3px] border border-[#e1c9c4] bg-[#f8eeeb] p-2.5 text-[12px] leading-5 text-[#8c4941]">{messages.error.message}</p>}
              {messages.isSuccess && messages.data.items.length === 0 && (
                <div className="px-3 py-6 text-center">
                  <div className="mx-auto mb-3 grid size-9 place-items-center rounded-[3px] border border-[#d8d1c6] bg-[#f1ede6] text-[#9b5047]"><ChatsCircle size={18} weight="duotone" /></div>
                  <h2 className="text-[12px] font-semibold">创建一个设计任务</h2>
                  <p className="mt-2 text-[12px] leading-5 text-[#7b746a]">任务只会在校验通过后一次性生成新 revision；生成中的内容不会写入正式文件。</p>
                </div>
              )}
              {messages.isSuccess && (
                <ol className="space-y-2.5">
                  {messages.data.items.filter(message => message.role === 'user' || message.taskId !== observedTaskId).map(message => (
                    <li className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`} key={message.id}>
                      <div className={`min-w-0 w-full rounded-[3px] border px-2.5 py-1.5 ${message.role === 'user' ? 'border-[#c8c0b4] bg-[#ebe6de] text-[#3f3b36]' : message.role === 'assistant' ? 'border-[#d7d1c7] bg-white text-[#4d4841]' : 'border-[#dfc9c4] bg-[#f8efec] text-[#86483f]'}`}>
                        <TaskScopeLabel scope={message.taskScope ?? null} />
                        <p className="whitespace-pre-wrap text-[12px] leading-5">{message.content}</p>
                        <p className="mt-1 font-mono text-[12px] uppercase tracking-[0.06em] text-[#9a9288]">{message.role === 'user' ? '任务要求' : message.role === 'assistant' ? '执行结果' : '任务事件'} · {formatRevisionDate(message.createdAt)}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
              {observedTaskId && task.data && (
                <TaskExecutionCard task={task.data} message={messages.data?.items.filter(item => item.taskId === observedTaskId && item.role !== 'user').at(-1)?.content ?? taskProgress} connection={streamNotice} lastHeartbeat={lastHeartbeat} />
              )}
            </div>
            <form className="border-t border-[#dfd9cf] bg-[#f5f2ec] p-2.5" onSubmit={submitDesignTask}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex rounded-[3px] bg-[#e8e3da] p-0.5">
                  <button className={`rounded-[2px] px-2 py-1 text-[12px] font-semibold ${taskScope === 'PAGE' ? 'bg-white text-[#3d3934] shadow-sm' : 'text-[#7b746b]'}`} disabled={isTaskActive(task.data?.status)} onClick={() => setTaskScope('PAGE')} type="button">当前页</button>
                  <button className={`rounded-[2px] px-2 py-1 text-[12px] font-semibold ${taskScope === 'PROJECT' ? 'bg-white text-[#3d3934] shadow-sm' : 'text-[#7b746b]'}`} disabled={isTaskActive(task.data?.status)} onClick={() => setTaskScope('PROJECT')} type="button">整个项目</button>
                </div>
                <span className="max-w-[125px] truncate font-mono text-[12px] text-[#8b8379]">{taskScope === 'PAGE' ? targetPage ?? '无 HTML 页面' : `${project.data.files.length} files`}</span>
              </div>
              <div className="rounded-[3px] border border-[#cbc4b9] bg-white focus-within:border-[#a85a50] focus-within:ring-2 focus-within:ring-[#a85a50]/10">
                <textarea
                  className="block min-h-16 w-full resize-none bg-transparent px-2.5 py-2 text-[12px] leading-5 outline-none placeholder:text-[#a0988e]"
                  disabled={isTaskActive(task.data?.status) || startTask.isPending}
                  maxLength={8000}
                  onChange={event => setInstruction(event.target.value)}
                  placeholder="例如：把首页改成安静的深色产品落地页，保留现有导航"
                  value={instruction}
                />
                <div className="flex items-center justify-between border-t border-[#eee9e1] px-2 py-1.5">
                  <select className="model-select mr-2 min-w-0 flex-1" aria-label="选择模型组合" value={activeConfig?.id ?? ''}
                    disabled={!selectedProviderId || !availableConfigs.length || selectModel.isPending || isTaskActive(task.data?.status) || startTask.isPending}
                    onChange={event => selectModel.mutate(event.target.value)}>
                    {!selectedProviderId && <option value="">{modelStatus.data?.modelId ?? '模型状态加载中'}</option>}
                    {selectedProviderId && !availableConfigs.length && <option value="">请先为此服务商保存组合</option>}
                    {selectedProviderId && availableConfigs.length > 0 && !activeConfig && <option value="" disabled>请选择模型组合</option>}
                    {availableConfigs.map(config => <option key={config.id} value={config.id}>{config.name}</option>)}
                  </select>
                  {isTaskActive(task.data?.status) ? (
                    <button className="inline-flex items-center gap-1 rounded-[3px] border border-[#d6c0bb] px-2 py-1 text-[12px] font-semibold text-[#94483f] hover:bg-[#f7e9e6] disabled:opacity-40" disabled={cancelTask.isPending || task.data?.status === 'COMMITTING'} onClick={() => cancelTask.mutate()} type="button"><StopCircle size={12} /> {task.data?.status === 'COMMITTING' ? '提交中' : '取消'}</button>
                  ) : (
                    <button className="inline-flex shrink-0 items-center gap-1 rounded-[3px] bg-[#393936] px-2 py-1 text-[12px] font-semibold text-white active:scale-[0.98] disabled:opacity-35" disabled={!instruction.trim() || startTask.isPending || !modelReady || (taskScope === 'PAGE' && !targetPage)} type="submit"><PaperPlaneTilt size={12} /> {startTask.isPending ? '提交中' : '执行'}</button>
                  )}
                </div>
              </div>
              {!modelReady && modelSettings.isSuccess && modelSelection.isSuccess && !selectModel.isPending && <p className="mt-2 flex items-start gap-1 text-[12px] leading-4 text-[#94483f]"><WarningCircle className="mt-0.5 shrink-0" size={11} /><button className="text-left underline" type="button" onClick={() => setModelSettingsOpen(true)}>请在 AI 模型配置中添加服务商、模型并保存组合。</button></p>}
              {(modelSettings.isError || modelSelection.isError || selectModel.isError || (!selectedProviderId && modelStatus.isError)) && <p className="mt-2 text-[12px] text-[#9a4038]" role="alert">{modelSettings.error?.message ?? modelSelection.error?.message ?? selectModel.error?.message ?? modelStatus.error?.message}<button type="button" className="ml-1 underline" onClick={() => { void modelSettings.refetch(); void modelSelection.refetch(); void modelStatus.refetch(); selectModel.reset(); }}>重试</button></p>}
              {(startTask.isError || cancelTask.isError) && <p className="mt-2 text-[12px] leading-4 text-[#9a4038]">{startTask.error?.message ?? cancelTask.error?.message}</p>}
            </form>
          </aside>

          <section className="col-start-2 row-start-1 grid min-h-0 min-w-0 grid-cols-1 grid-rows-[36px_minmax(0,1fr)] bg-[#efebe3]">
            <div className="flex items-center justify-between border-b border-[#d6d0c5] bg-[#faf9f5] px-2.5">
              <div className="flex items-center rounded-[3px] bg-[#ebe7df] p-0.5">
                <button className={`design-tab ${tab === 'preview' ? 'design-tab-active' : ''}`} onClick={() => setTab('preview')} disabled={!activeIsPage} type="button"><Eye size={14} /> 预览</button>
                <button className={`design-tab ${tab === 'code' ? 'design-tab-active' : ''}`} onClick={() => setTab('code')} type="button"><Code size={14} /> 代码</button>
              </div>
              {tab === 'preview' && activeIsPage && (
                <ViewportControls order={layout.order} viewport={layout.viewport} onSelect={layout.select}
                  onReorder={layout.reorder} isSaving={layout.isSaving} error={layout.error} onRetry={layout.retry} />
              )}
            </div>

            <div className="min-h-0 min-w-0">
              {!activePath && <EmptyDesignPane />}
              {activePath && tab === 'code' && file.isPending && <PaneSkeleton />}
              {activePath && tab === 'code' && file.isError && <PaneError message={file.error.message} />}
              {activePath && tab === 'code' && file.isSuccess && (
                <SourceEditor
                  initialValue={file.data.content}
                  isSaving={save.isPending}
                  key={`${file.data.path}:${file.data.hash}`}
                  onSave={content => save.mutate(content)}
                  onDirtyChange={setEditorDirty}
                  readOnly={rename.isPending}
                  path={file.data.path}
                  saveError={save.error}
                />
              )}
              {activePath && tab === 'preview' && !activeIsPage && <PaneError message="当前文件不是 HTML 页面，请切换到代码视图。" />}
              {activePath && tab === 'preview' && activeIsPage && preview.isPending && <PaneSkeleton />}
              {activePath && tab === 'preview' && activeIsPage && preview.isError && <PaneError message={preview.error.message} />}
              {activePath && tab === 'preview' && activeIsPage && preview.isSuccess && <PreviewFrame url={preview.data.url} viewportWidth={viewportWidths[layout.viewport]} />}
            </div>
          </section>
        </div>

        <footer className="flex items-center justify-between border-t border-[#d6d0c5] bg-[#f1eee7] px-3 font-mono text-[8px] text-[#7e776e]">
          <span className="min-w-0 truncate" role="status" title={fileNotice || activePath}>{fileNotice || activePath || '未选择文件'}</span>
          <span className="flex items-center gap-3"><span>r{project.data.revisionNumber}</span><span>{project.data.files.length} files</span><span className={isTaskActive(task.data?.status) ? 'text-[#9a5b3f]' : 'text-[#54715f]'}>{isTaskActive(task.data?.status) ? taskStatusLabel(task.data?.status).toUpperCase() : 'READY'}</span></span>
        </footer>
      </section>

      {historyOpen && (
        <div className="fixed inset-0 bg-[#2b2925]/18" role="presentation" onMouseDown={() => setHistoryOpen(false)}>
          <aside className="absolute inset-y-0 right-0 flex w-[360px] flex-col border-l border-[#cbc4b9] bg-[#faf9f5] shadow-[-22px_0_60px_-45px_rgba(44,38,31,0.55)]" onMouseDown={event => event.stopPropagation()}>
            <header className="flex h-12 items-center justify-between border-b border-[#ddd7cd] px-4">
              <div><h2 className="text-sm font-semibold">设计历史</h2><p className="font-mono text-[10px] text-[#8a8379]">恢复会创建新的 revision</p></div>
              <button className="icon-button" onClick={() => setHistoryOpen(false)} title="关闭" type="button"><X size={16} /></button>
            </header>
            <div className="flex-1 overflow-auto px-4 py-3">
              {revisions.isPending && <PaneSkeleton compact />}
              {revisions.isError && <PaneError message={revisions.error.message} />}
              {revisions.isSuccess && revisions.data.items.length === 0 && <p className="py-12 text-center text-sm text-[#817a70]">暂无可见检查点。</p>}
              {revisions.isSuccess && (
                <ol className="relative border-l border-[#d9d2c7] pl-5">
                  {revisions.data.items.map(revision => (
                    <li className="relative pb-5" key={revision.id}>
                      <span className="absolute -left-[25px] top-1.5 size-2 rounded-[3px] border-2 border-[#faf9f5] bg-[#a4493f] ring-1 ring-[#cfc8bd]" />
                      <div className="flex items-start justify-between gap-3">
                        <div><p className="text-sm font-medium">{revision.summary}</p><p className="mt-1 font-mono text-[10px] text-[#8a8379]">r{revision.number} · {revision.source} · {formatRevisionDate(revision.createdAt)}</p></div>
                        {revision.id !== project.data.currentRevisionId && <button className="shrink-0 rounded-[3px] border border-[#d0c9be] px-2 py-1 text-[10px] hover:bg-[#eee9e1] disabled:opacity-40" disabled={restore.isPending} onClick={() => restore.mutate(revision.id)} type="button">恢复</button>}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
              {restore.isError && <p className="mt-3 text-xs text-[#9a4038]" role="alert">{restore.error.message}</p>}
            </div>
          </aside>
        </div>
      )}
    </>
  );
}

function WorkbenchLoading() {
  return <div className="grid min-h-[calc(100dvh-2.5rem)] place-items-center"><div className="w-72 space-y-3" role="status"><div className="skeleton h-4 w-2/3 rounded-[3px]" /><div className="skeleton h-3 w-full rounded-[3px]" /><div className="skeleton h-3 w-4/5 rounded-[3px]" /></div></div>;
}

function WorkbenchError({ message }: { message: string }) {
  return <div className="grid min-h-[calc(100dvh-2.5rem)] place-items-center px-6 text-center"><div><h1 className="text-2xl font-semibold tracking-[-0.04em]">工作台未能打开</h1><p className="mt-3 text-sm text-[#8c4941]">{message}</p><Link className="mt-6 inline-flex items-center gap-2 border-b border-[#2b2925] pb-1 text-sm" to="/projects"><ArrowLeft size={15} /> 返回项目列表</Link></div></div>;
}

function PaneSkeleton({ compact = false }: { compact?: boolean }) {
  return <div className={`space-y-3 p-4 ${compact ? '' : 'h-full bg-[#ebe7df]'}`} role="status"><div className="skeleton h-4 w-1/4 rounded-[3px]" /><div className="skeleton h-3 w-3/4 rounded-[3px]" /><div className="skeleton h-3 w-1/2 rounded-[3px]" /></div>;
}

function PaneError({ message }: { message: string }) {
  return <div className="grid h-full place-items-center p-8 text-center"><div className="max-w-sm"><p className="font-medium text-[#823f38]">无法显示当前内容</p><p className="mt-2 text-xs leading-6 text-[#86645f]">{message}</p></div></div>;
}

function EmptyDesignPane() {
  return <div className="grid h-full place-items-center text-center"><div><FileHtml className="mx-auto mb-3 text-[#91897f]" size={32} weight="thin" /><p className="text-sm font-medium">选择一个文件开始</p><p className="mt-1 text-xs text-[#80786f]">HTML 页面可以预览，文本文件可以直接编辑。</p></div></div>;
}
