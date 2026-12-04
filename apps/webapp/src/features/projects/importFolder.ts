import { projectFileExtensions, type ImportProjectInput } from '@xhm-design/contracts';

const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;
const MAX_ASSET_FILE_BYTES = 10 * 1024 * 1024;
const MAX_PROJECT_BYTES = 50 * 1024 * 1024;
const MAX_PROJECT_FILES = 100;
const textExtensions = new Set(['.html', '.css', '.js', '.json']);
const allowedExtensions = new Set<string>(projectFileExtensions);
const ignoredRootNames = new Set(['.git', '.ssh', 'node_modules']);
const ignoredFileNames = new Set(['.DS_Store', '.env', 'Thumbs.db', 'desktop.ini']);

export type PreparedFolderImport = {
  input: ImportProjectInput;
  ignoredCount: number;
  totalBytes: number;
};

function extensionFor(path: string) {
  const index = path.lastIndexOf('.');
  return index >= 0 ? path.slice(index).toLowerCase() : '';
}

function encodeBase64(bytes: Uint8Array) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function selectionPath(file: File) {
  const source = file.webkitRelativePath || file.name;
  const segments = source.split('/').filter(Boolean);
  return {
    rootName: file.webkitRelativePath && segments.length > 1 ? segments[0]! : '',
    path: (file.webkitRelativePath && segments.length > 1 ? segments.slice(1) : segments).join('/').normalize('NFC'),
  };
}

export async function prepareFolderImport(selection: FileList | readonly File[]): Promise<PreparedFolderImport> {
  const selectedFiles = Array.from(selection);
  if (selectedFiles.length === 0) throw new Error('请选择一个包含设计文件的文件夹。');

  let rootName = '';
  let ignoredCount = 0;
  let totalBytes = 0;
  const paths = new Set<string>();
  const accepted: Array<{ file: File; path: string }> = [];
  const unsupported: string[] = [];

  for (const file of selectedFiles) {
    const selected = selectionPath(file);
    rootName ||= selected.rootName;
    const segments = selected.path.split('/');
    const fileName = segments.at(-1) ?? '';
    if (
      !selected.path
      || ignoredRootNames.has(segments[0]!)
      || ignoredFileNames.has(fileName)
      || fileName.startsWith('.env.')
      || fileName === '.gitignore'
      || fileName === '.gitkeep'
    ) {
      ignoredCount += 1;
      continue;
    }

    const extension = extensionFor(selected.path);
    if (!allowedExtensions.has(extension)) {
      unsupported.push(selected.path);
      continue;
    }
    if (paths.has(selected.path)) throw new Error(`文件夹包含重复路径：${selected.path}`);
    paths.add(selected.path);

    const fileLimit = textExtensions.has(extension) ? MAX_TEXT_FILE_BYTES : MAX_ASSET_FILE_BYTES;
    if (file.size > fileLimit) throw new Error(`文件 ${selected.path} 超过大小限制。`);
    totalBytes += file.size;
    accepted.push({ file, path: selected.path });
  }

  if (unsupported.length > 0) {
    const examples = unsupported.slice(0, 3).join('、');
    const suffix = unsupported.length > 3 ? ` 等 ${unsupported.length} 个文件` : '';
    throw new Error(`文件夹包含暂不支持的文件：${examples}${suffix}。`);
  }
  if (accepted.length === 0) throw new Error('文件夹内没有可导入的设计文件。');
  if (accepted.length > MAX_PROJECT_FILES) throw new Error(`项目文件数量不能超过 ${MAX_PROJECT_FILES} 个。`);
  if (totalBytes > MAX_PROJECT_BYTES) throw new Error('项目当前内容总量不能超过 50 MiB。');
  if (!accepted.some(item => extensionFor(item.path) === '.html')) {
    throw new Error('导入文件夹至少需要包含一个 HTML 文件。');
  }

  const files: ImportProjectInput['files'] = [];
  for (const item of accepted) {
    const bytes = new Uint8Array(await item.file.arrayBuffer());
    files.push({ path: item.path, contentBase64: encodeBase64(bytes) });
  }

  const name = rootName.trim().slice(0, 120) || '导入项目';
  return { input: { name, files }, ignoredCount, totalBytes };
}
