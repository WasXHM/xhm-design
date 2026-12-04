import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowRight, FolderOpen, FolderSimple, PencilSimple, Plus, Trash, UploadSimple } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { createProject, deleteProject, importProjectFolder, listProjects, renameProject } from '../features/projects/api.js';
import { prepareFolderImport } from '../features/projects/importFolder.js';

const projectsKey = ['projects'];

function formatDate(value: string) {
  return new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    .format(new Date(value));
}

export function ProjectListPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [readingFolder, setReadingFolder] = useState(false);
  const [folderProgress, setFolderProgress] = useState('');
  const [folderError, setFolderError] = useState('');
  const folderInputRef = useRef<HTMLInputElement>(null);
  const projects = useQuery({ queryKey: projectsKey, queryFn: ({ signal }) => listProjects(signal) });
  const create = useMutation({
    mutationFn: createProject,
    onSuccess: async project => {
      setName('');
      await queryClient.invalidateQueries({ queryKey: projectsKey });
      navigate(`/projects/${project.id}`);
    },
  });
  const rename = useMutation({
    mutationFn: ({ id, nextName }: { id: string; nextName: string }) => renameProject(id, { name: nextName }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: projectsKey }),
  });
  const remove = useMutation({
    mutationFn: deleteProject,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: projectsKey }),
  });
  const importFolder = useMutation({
    mutationFn: importProjectFolder,
    onSuccess: async project => {
      await queryClient.invalidateQueries({ queryKey: projectsKey });
      navigate(`/projects/${project.id}`);
    },
  });

  useEffect(() => {
    const input = folderInputRef.current;
    if (!input) return;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim()) create.mutate({ name });
  }

  function askRename(id: string, currentName: string) {
    const nextName = window.prompt('输入新的项目名称', currentName)?.trim();
    if (nextName && nextName !== currentName) rename.mutate({ id, nextName });
  }

  function askDelete(id: string, currentName: string) {
    if (window.confirm(`确认删除“${currentName}”？项目历史也会一并移除。`)) remove.mutate(id);
  }

  async function selectFolder(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const selection = input.files;
    if (!selection?.length) return;
    setReadingFolder(true);
    setFolderError('');
    setFolderProgress('正在读取文件夹…');
    try {
      const prepared = await prepareFolderImport(selection);
      const ignored = prepared.ignoredCount > 0 ? `，已忽略 ${prepared.ignoredCount} 个系统或保留文件` : '';
      setFolderProgress(`正在导入 ${prepared.input.files.length} 个文件${ignored}…`);
      await importFolder.mutateAsync(prepared.input);
    } catch (error) {
      setFolderError(error instanceof Error ? error.message : '文件夹导入失败。');
      setFolderProgress('');
    } finally {
      setReadingFolder(false);
      input.value = '';
    }
  }

  return (
    <section className="mx-auto max-w-[1180px] px-5 py-10 md:px-8 md:py-16">
      <div className="grid items-end gap-10 border-b border-[#cdc7bc] pb-10 md:grid-cols-[1.45fr_0.75fr] md:pb-14">
        <div>
          <p className="mb-4 font-mono text-[11px] font-semibold tracking-[0.16em] text-[#a4493f]">HTML FIRST WORKSPACE</p>
          <h1 className="max-w-[740px] text-4xl font-semibold leading-[0.98] tracking-[-0.055em] md:text-6xl">
            让页面设计直接成为可运行的源码。
          </h1>
        </div>
        <p className="max-w-[46ch] text-sm leading-7 text-[#6f685f] md:justify-self-end">
          在同一个工作台里创建、预览和持续修改 HTML 项目。每次成功保存都有明确版本，不维护第二份画布数据。
        </p>
      </div>

      <div className="grid gap-12 pt-10 md:grid-cols-[minmax(0,1fr)_320px] md:pt-12">
        <div>
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-lg font-semibold tracking-[-0.025em]">最近项目</h2>
            {projects.isSuccess && <span className="font-mono text-xs text-[#8a8379]">{projects.data.items.length} 个项目</span>}
          </div>

          {projects.isPending && (
            <div className="divide-y divide-[#ddd8ce] border-y border-[#ddd8ce]" role="status" aria-label="正在加载项目">
              {[0, 1, 2].map(index => (
                <div className="flex items-center gap-4 py-5" key={index}>
                  <span className="skeleton size-9 rounded-[3px]" />
                  <span className="skeleton h-4 w-1/3 rounded-[3px]" />
                  <span className="skeleton ml-auto h-3 w-24 rounded-[3px]" />
                </div>
              ))}
            </div>
          )}

          {projects.isError && (
            <div className="border-l-2 border-[#a4493f] bg-[#f1e7e2] px-5 py-4 text-sm text-[#74362f]" role="alert">
              <p className="font-semibold">项目列表未能载入</p>
              <p className="mt-1 text-[#80544e]">{projects.error.message}</p>
            </div>
          )}

          {projects.isSuccess && projects.data.items.length === 0 && (
            <div className="grid min-h-64 place-items-center border-y border-[#ddd8ce] text-center">
              <div className="max-w-xs">
                <FolderSimple className="mx-auto mb-4 text-[#999187]" size={34} weight="thin" />
                <h3 className="font-semibold">还没有设计项目</h3>
                <p className="mt-2 text-sm leading-6 text-[#7a736a]">在右侧输入名称，工作台会创建一组可立即编辑和预览的起始文件。</p>
              </div>
            </div>
          )}

          {projects.isSuccess && projects.data.items.length > 0 && (
            <ul className="divide-y divide-[#ddd8ce] border-y border-[#ddd8ce]">
              {projects.data.items.map((project, index) => (
                <li className="project-row group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 py-4" key={project.id} style={{ animationDelay: `${index * 60}ms` }}>
                  <span className="grid size-9 place-items-center rounded-[3px] border border-[#d6d0c6] bg-[#fbfaf7] text-[#8d463e]">
                    <FolderSimple size={18} weight="duotone" />
                  </span>
                  <Link className="min-w-0" to={`/projects/${project.id}`}>
                    <span className="block truncate text-sm font-semibold tracking-[-0.01em]">{project.name}</span>
                    <span className="mt-1 block font-mono text-[11px] text-[#8a8379]">
                      {project.pageCount} 个页面 · r{project.revisionNumber} · {formatDate(project.updatedAt)}
                    </span>
                  </Link>
                  <div className="flex items-center gap-1">
                    <button className="icon-button" type="button" title="重命名" onClick={() => askRename(project.id, project.name)}>
                      <PencilSimple size={16} />
                    </button>
                    <button className="icon-button text-[#9a4940]" type="button" title="删除" onClick={() => askDelete(project.id, project.name)}>
                      <Trash size={16} />
                    </button>
                    <Link className="ml-1 grid size-8 place-items-center rounded-[3px] bg-[#2f302d] text-white transition-transform duration-300 group-hover:translate-x-0.5" to={`/projects/${project.id}`} title="打开工作台">
                      <ArrowRight size={15} />
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {(rename.isError || remove.isError) && (
            <p className="mt-4 text-sm text-[#9a4038]" role="alert">{rename.error?.message ?? remove.error?.message}</p>
          )}
        </div>

        <aside className="h-fit border-t-2 border-[#2f302d] pt-5 md:sticky md:top-24">
          <div className="mb-7 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold">新建设计项目</p>
              <p className="mt-1 text-xs text-[#817a70]">只需要一个名称即可开始</p>
            </div>
            <Plus size={19} />
          </div>
          <form className="space-y-3" onSubmit={submit}>
            <div>
              <label className="mb-2 block text-xs font-medium" htmlFor="project-name">项目名称</label>
              <input
                className="w-full rounded-[3px] border border-[#c9c2b7] bg-[#fbfaf7] px-3.5 py-3 text-sm outline-none transition-shadow placeholder:text-[#aaa298] focus:border-[#a4493f] focus:ring-3 focus:ring-[#a4493f]/10"
                id="project-name"
                maxLength={120}
                onChange={event => setName(event.target.value)}
                placeholder="例如：夜间情绪记录"
                value={name}
              />
              <p className="mt-2 text-[11px] leading-5 text-[#8a8379]">默认创建 index.html 与共享样式文件。</p>
            </div>
            <button
              className="flex w-full items-center justify-between rounded-[3px] bg-[#a4493f] px-4 py-3 text-sm font-semibold text-white transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!name.trim() || create.isPending}
              type="submit"
            >
              <span>{create.isPending ? '正在建立工作台…' : '创建并打开'}</span>
              <ArrowRight size={16} />
            </button>
            {create.isError && <p className="text-xs leading-5 text-[#9a4038]" role="alert">{create.error.message}</p>}
          </form>

          <div className="mt-7 border-t border-[#d7d1c7] pt-5">
            <div className="mb-3 flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold">导入已有文件夹</p>
                <p className="mt-1 text-xs leading-5 text-[#817a70]">保留目录结构并创建初始 revision</p>
              </div>
              <FolderOpen className="mt-0.5 shrink-0 text-[#8d463e]" size={19} />
            </div>
            <input
              className="hidden"
              multiple
              onChange={selectFolder}
              ref={folderInputRef}
              type="file"
            />
            <button
              className="flex w-full items-center justify-between rounded-[3px] border border-[#bdb5a9] bg-[#fbfaf7] px-4 py-3 text-sm font-semibold text-[#3d3934] transition-colors hover:bg-[#eee9e1] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              disabled={readingFolder || importFolder.isPending}
              onClick={() => {
                setFolderError('');
                setFolderProgress('');
                folderInputRef.current?.click();
              }}
              type="button"
            >
              <span>{readingFolder ? '正在读取文件…' : importFolder.isPending ? '正在创建项目…' : '选择本地文件夹'}</span>
              <UploadSimple size={16} />
            </button>
            <p className="mt-2 text-[11px] leading-5 text-[#8a8379]">支持 HTML、CSS、JS、JSON、常见图片与字体；至少包含一个 HTML 文件。</p>
            {folderProgress && <p className="mt-2 text-xs leading-5 text-[#67615a]" role="status">{folderProgress}</p>}
            {folderError && <p className="mt-2 text-xs leading-5 text-[#9a4038]" role="alert">{folderError}</p>}
          </div>
        </aside>
      </div>
    </section>
  );
}
