import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectModel } from '../models/index.js';
import { projectRepository } from '../repositories/projects.js';
import { LocalBlobStore } from '../storage/BlobStore.js';
import { mimeTypeForPath } from '../storage/pathGuard.js';
import { AppError } from '../errors/AppError.js';
import { createRevisionService } from './revisions.js';

afterEach(() => vi.restoreAllMocks());

function setup(paths = ['index.html', 'pages/home.html', 'assets/pixel.png']) {
  const projectId = randomUUID(), baseRevisionId = randomUUID(), revisionId = randomUUID();
  const manifest = paths.map((path, index) => ({ path, blobHash: String(index + 1).repeat(64), byteSize: 23 + index, mimeType: mimeTypeForPath(path), lastRevisionId: baseRevisionId }));
  vi.spyOn(projectRepository, 'requireProject').mockResolvedValue(ProjectModel.build({ id: projectId, name: '重命名测试', currentRevisionId: baseRevisionId, revisionNumber: 1 }));
  vi.spyOn(projectRepository, 'currentFiles').mockResolvedValue(manifest);
  const commit = vi.spyOn(projectRepository, 'commit').mockResolvedValue({ revisionId, revisionNumber: 2 });
  const store = new LocalBlobStore('/unused-file-rename-test');
  const read = vi.spyOn(store, 'getBuffer'), write = vi.spyOn(store, 'putBytes');
  return { projectId, baseRevisionId, revisionId, manifest, commit, read, write, service: createRevisionService(store) };
}

describe('atomic file rename', () => {
  it.each([['pages/home.html', '首页.html', 'pages/首页.html'], ['assets/pixel.png', '图标.png', 'assets/图标.png']])('renames %s without rewriting file content', async (path, name, expectedPath) => {
    const { projectId, baseRevisionId, revisionId, manifest, commit, read, write, service } = setup();
    const before = structuredClone(manifest);
    const result = await service.rename(projectId, { baseRevisionId, path, name });
    expect(result).toEqual({ revisionId, revisionNumber: 2, path: expectedPath, changedFiles: [path, expectedPath].sort(), isCheckpoint: true });
    const input = commit.mock.calls[0]![0];
    expect(input).toMatchObject({ projectId, baseRevisionId, source: 'MANUAL', isCheckpoint: true, checkpointBase: true });
    expect(input.manifest).toHaveLength(before.length);
    expect(input.manifest.find(file => file.path === expectedPath)).toEqual({ ...before.find(file => file.path === path), path: expectedPath });
    expect(input.manifest.some(file => file.path === path)).toBe(false);
    expect(manifest).toEqual(before);
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it.each([
    ['index.html', 'index.html', 'NO_CHANGES'],
    ['pages/home.html', '../index.html', undefined],
    ['index.html', 'other.exe', 'CHANGE_REJECTED'],
    ['index.html', 'bad%2fpath.html', 'INVALID_PATH'],
    ['missing.html', 'other.html', 'FILE_NOT_FOUND'],
    ['pages/home.html', 'taken.html', 'FILE_ALREADY_EXISTS'],
    ['assets/pixel.png', 'bad\u0000.png', 'INVALID_PATH'],
  ])('rejects invalid rename %s to %s before committing', async (path, name, code) => {
    const { projectId, baseRevisionId, commit, service } = setup(['index.html', 'pages/home.html', 'pages/taken.html', 'assets/pixel.png']);
    const result = service.rename(projectId, { baseRevisionId, path, name });
    if (code) await expect(result).rejects.toMatchObject({ code });
    else await expect(result).rejects.toThrow();
    expect(commit).not.toHaveBeenCalled();
  });

  it('does not allow renaming away the last HTML page', async () => {
    const { projectId, baseRevisionId, commit, service } = setup(['index.html']);
    await expect(service.rename(projectId, { baseRevisionId, path: 'index.html', name: 'index.txt' })).rejects.toMatchObject({ code: 'CHANGE_REJECTED' });
    await expect(service.rename(projectId, { baseRevisionId, path: 'index.html', name: 'index.js' })).rejects.toMatchObject({ code: 'CHANGE_REJECTED' });
    expect(commit).not.toHaveBeenCalled();
  });

  it('rejects stale revisions and preserves a conflict raised by the atomic commit', async () => {
    const { projectId, baseRevisionId, commit, service } = setup();
    await expect(service.rename(projectId, { baseRevisionId: randomUUID(), path: 'index.html', name: 'home.html' })).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
    expect(commit).not.toHaveBeenCalled();
    commit.mockRejectedValue(new AppError(409, 'REVISION_CONFLICT', 'conflict'));
    await expect(service.rename(projectId, { baseRevisionId, path: 'index.html', name: 'home.html' })).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('normalizes Unicode names before detecting duplicate files', async () => {
    const { projectId, baseRevisionId, commit, service } = setup(['index.html', 'pages/café.html', 'pages/home.html']);
    await expect(service.rename(projectId, { baseRevisionId, path: 'pages/home.html', name: 'cafe\u0301.html' })).rejects.toMatchObject({ code: 'FILE_ALREADY_EXISTS' });
    expect(commit).not.toHaveBeenCalled();
  });
});
