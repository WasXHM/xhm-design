import { extname } from 'node:path';
import type { CreateProjectInput, ImportProjectInput, ProjectDetail, ProjectLayout, ProjectSummary } from '@xhm-design/contracts';
import type { ProjectModel } from '../models/Project.js';
import { AppError } from '../errors/AppError.js';
import { projectRepository, type ManifestEntry } from '../repositories/projects.js';
import { blobStore, type LocalBlobStore } from '../storage/BlobStore.js';
import { mimeTypeForPath, normalizeProjectPath } from '../storage/pathGuard.js';

const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;
const MAX_ASSET_FILE_BYTES = 10 * 1024 * 1024;
const MAX_PROJECT_BYTES = 50 * 1024 * 1024;
const MAX_PROJECT_FILES = 100;
const textExtensions = new Set(['.html', '.css', '.js', '.json']);

const starterFiles = {
  'index.html': `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>新设计项目</title>
    <link rel="stylesheet" href="./styles/global.css" />
  </head>
  <body>
    <main class="starter">
      <p class="eyebrow">XHM_Design</p>
      <h1>从一个真实页面开始。</h1>
      <p>编辑这组 HTML 与 CSS，预览会始终使用最近一次成功保存的版本。</p>
    </main>
  </body>
</html>
`,
  'styles/global.css': `:root {
  color: #2b2925;
  background: #f5f2eb;
  font-family: ui-sans-serif, system-ui, sans-serif;
}

* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; }
.starter { width: min(720px, calc(100% - 48px)); margin: 18vh auto 0; }
.eyebrow { color: #9e3d35; font-size: 12px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; }
h1 { max-width: 12ch; margin: 12px 0; font-size: clamp(42px, 8vw, 76px); line-height: .98; letter-spacing: -.055em; }
.starter > p:last-child { max-width: 52ch; color: #67615a; line-height: 1.7; }
`,
} as const;

function toSummary(model: ProjectModel, pageCount: number): ProjectSummary {
  if (!model.currentRevisionId) throw new Error('Project has no current revision');
  return {
    id: model.id,
    name: model.name,
    currentRevisionId: model.currentRevisionId,
    revisionNumber: Number(model.revisionNumber),
    pageCount,
    createdAt: model.createdAt.toISOString(),
    updatedAt: model.updatedAt.toISOString(),
  };
}

function toDetail(model: ProjectModel, pageCount: number, files: ManifestEntry[]): ProjectDetail {
  return {
    ...toSummary(model, pageCount),
    viewportOrder: model.viewportOrder,
    files: files.map(file => ({
      path: file.path,
      mimeType: file.mimeType,
      byteSize: file.byteSize,
      lastRevisionId: file.lastRevisionId,
    })),
  };
}

export async function prepareImportedFiles(input: ImportProjectInput, store: LocalBlobStore = blobStore) {
  if (input.files.length > MAX_PROJECT_FILES) {
    throw new AppError(413, 'CONTENT_TOO_LARGE', `项目文件数量不能超过 ${MAX_PROJECT_FILES} 个。`);
  }

  const paths = new Set<string>();
  let totalBytes = 0;
  const decoded = input.files.map(file => {
    const path = normalizeProjectPath(file.path);
    if (paths.has(path)) throw new AppError(400, 'INVALID_ARGUMENT', `导入文件夹包含重复路径：${path}`);
    paths.add(path);

    const content = Buffer.from(file.contentBase64, 'base64');
    const extension = extname(path).toLowerCase();
    const fileLimit = textExtensions.has(extension) ? MAX_TEXT_FILE_BYTES : MAX_ASSET_FILE_BYTES;
    if (content.byteLength > fileLimit) {
      throw new AppError(413, 'CONTENT_TOO_LARGE', `文件 ${path} 超过大小限制。`);
    }
    totalBytes += content.byteLength;
    return { path, content };
  });

  if (totalBytes > MAX_PROJECT_BYTES) {
    throw new AppError(413, 'CONTENT_TOO_LARGE', '项目当前内容总量超过 50 MiB 限制。');
  }
  if (!decoded.some(file => extname(file.path).toLowerCase() === '.html')) {
    throw new AppError(422, 'CHANGE_REJECTED', '导入文件夹至少需要包含一个 HTML 文件。');
  }

  return Promise.all(decoded.map(async file => {
    const stored = await store.putBytes(file.content);
    return {
      path: file.path,
      blobHash: stored.hash,
      byteSize: stored.byteSize,
      mimeType: mimeTypeForPath(file.path),
    };
  }));
}

export function createProjectService(store: LocalBlobStore = blobStore) {
  return {
    async list() {
      const projects = await projectRepository.list();
      return { items: projects.map(({ model, pageCount }) => toSummary(model, pageCount)) };
    },

    async get(projectId: string) {
      const [project, files, pageCount] = await Promise.all([
        projectRepository.requireProject(projectId),
        projectRepository.currentFiles(projectId),
        projectRepository.pageCount(projectId),
      ]);
      return toDetail(project, pageCount, files);
    },

    async create(input: CreateProjectInput) {
      const files = await Promise.all(Object.entries(starterFiles).map(async ([path, content]) => {
        const stored = await store.putText(content);
        return {
          path,
          blobHash: stored.hash,
          byteSize: stored.byteSize,
          mimeType: mimeTypeForPath(path),
        };
      }));
      const project = await projectRepository.createInitial(input.name, files);
      return toDetail(project, files.filter(file => file.path.toLowerCase().endsWith('.html')).length, files.map(file => ({
        ...file,
        lastRevisionId: project.currentRevisionId!,
      })));
    },

    async importFolder(input: ImportProjectInput) {
      const files = await prepareImportedFiles(input, store);
      const project = await projectRepository.createInitial(input.name, files, '从本地文件夹导入');
      return toDetail(project, files.filter(file => file.path.toLowerCase().endsWith('.html')).length, files.map(file => ({
        ...file,
        lastRevisionId: project.currentRevisionId!,
      })));
    },

    async rename(projectId: string, input: CreateProjectInput) {
      const project = await projectRepository.rename(projectId, input.name);
      const [files, pageCount] = await Promise.all([
        projectRepository.currentFiles(projectId),
        projectRepository.pageCount(projectId),
      ]);
      return toDetail(project, pageCount, files);
    },

    async saveLayout(projectId: string, input: ProjectLayout): Promise<ProjectLayout> {
      const project = await projectRepository.saveLayout(projectId, input.viewportOrder);
      return { viewportOrder: project.viewportOrder };
    },

    async remove(projectId: string) {
      await projectRepository.remove(projectId);
    },
  };
}

export const projectService = createProjectService();
export type ProjectService = ReturnType<typeof createProjectService>;
