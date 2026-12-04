import { describe, expect, it } from 'vitest';
import { prepareFolderImport } from './importFolder.js';

function folderFile(path: string, content: string | Uint8Array) {
  const segments = path.split('/');
  const part = typeof content === 'string' ? content : new Uint8Array(content).buffer;
  const file = new File([part], segments.at(-1)!, { type: 'application/octet-stream' });
  Object.defineProperty(file, 'webkitRelativePath', { value: path });
  return file;
}

describe('prepareFolderImport', () => {
  it('preserves folder-relative paths and binary bytes', async () => {
    const prepared = await prepareFolderImport([
      folderFile('静态站点/index.html', '<!doctype html><img src="assets/cover.png">'),
      folderFile('静态站点/styles/site.css', 'body{}'),
      folderFile('静态站点/assets/cover.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47])),
      folderFile('静态站点/.DS_Store', 'ignored'),
    ]);

    expect(prepared.input.name).toBe('静态站点');
    expect(prepared.input.files.map(file => file.path)).toEqual([
      'index.html',
      'styles/site.css',
      'assets/cover.png',
    ]);
    expect(prepared.input.files[2]!.contentBase64).toBe('iVBORw==');
    expect(prepared.ignoredCount).toBe(1);
  });

  it('reports unsupported files instead of silently dropping resources', async () => {
    await expect(prepareFolderImport([
      folderFile('站点/index.html', '<h1>首页</h1>'),
      folderFile('站点/assets/logo.svg', '<svg></svg>'),
    ])).rejects.toThrow('assets/logo.svg');
  });
});
