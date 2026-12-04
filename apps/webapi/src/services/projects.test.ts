import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ImportProjectInput } from '@xhm-design/contracts';
import { AppError } from '../errors/AppError.js';
import { LocalBlobStore } from '../storage/BlobStore.js';
import { prepareImportedFiles } from './projects.js';

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

async function createStore() {
  const root = await mkdtemp(join(tmpdir(), 'xhm-import-'));
  temporaryRoots.push(root);
  return new LocalBlobStore(root);
}

function input(files: ImportProjectInput['files']): ImportProjectInput {
  return { name: '导入项目', files };
}

describe('project folder import', () => {
  it('stores text and binary files while preserving relative paths', async () => {
    const store = await createStore();
    const html = Buffer.from('<!doctype html><link rel="stylesheet" href="styles/site.css">');
    const image = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const files = await prepareImportedFiles(input([
      { path: 'index.html', contentBase64: html.toString('base64') },
      { path: 'assets/cover.png', contentBase64: image.toString('base64') },
    ]), store);

    expect(files.map(file => file.path)).toEqual(['index.html', 'assets/cover.png']);
    expect(files[1]).toMatchObject({ mimeType: 'image/png', byteSize: 4 });
    expect(await store.getBuffer(files[0]!.blobHash)).toEqual(html);
    expect(await store.getBuffer(files[1]!.blobHash)).toEqual(image);
  });

  it('rejects unsafe paths before writing an initial revision', async () => {
    const store = await createStore();
    await expect(prepareImportedFiles(input([
      { path: '../index.html', contentBase64: Buffer.from('<h1>危险</h1>').toString('base64') },
    ]), store)).rejects.toBeInstanceOf(AppError);
  });

  it('requires at least one HTML page', async () => {
    const store = await createStore();
    await expect(prepareImportedFiles(input([
      { path: 'styles/site.css', contentBase64: Buffer.from('body{}').toString('base64') },
    ]), store)).rejects.toMatchObject({ code: 'CHANGE_REJECTED' });
  });
});
