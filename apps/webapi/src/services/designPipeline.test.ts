import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AppError } from '../errors/AppError.js';
import type { ManifestEntry } from '../repositories/projects.js';
import { LocalBlobStore } from '../storage/BlobStore.js';
import { changeValidator } from './changeValidator.js';
import { createContextBuilder } from './contextBuilder.js';

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

function manifest(path: string, content: string, revisionId: string): ManifestEntry {
  return {
    path,
    blobHash: createHash('sha256').update(content).digest('hex'),
    byteSize: Buffer.byteLength(content),
    mimeType: path.endsWith('.css') ? 'text/css' : 'text/html',
    lastRevisionId: revisionId,
  };
}

describe('design task context and change validation', () => {
  const context = {
    scope: { type: 'PAGE' as const, targetPath: 'index.html' },
    files: [],
    projectFileManifest: [],
    recentMessages: [],
    allowedPaths: new Set(['index.html']),
  };

  it('loads the target page and direct text dependencies from the fixed revision', async () => {
    const root = await mkdtemp(join(tmpdir(), 'xhm-context-'));
    temporaryRoots.push(root);
    const store = new LocalBlobStore(root);
    const revisionId = randomUUID();
    const html = '<!doctype html><link rel="stylesheet" href="./styles/global.css"><a href="about.html">About</a><h1>Home</h1>';
    const css = 'body { color: #222; }';
    const about = '<h1>About</h1>';
    await Promise.all([store.putText(html), store.putText(css), store.putText(about)]);
    const files = [
      manifest('index.html', html, revisionId),
      manifest('styles/global.css', css, revisionId),
      manifest('about.html', about, revisionId),
    ];
    const builder = createContextBuilder(
      store,
      { revisionFiles: async () => files },
      { messagesForConversation: async () => [] },
      100_000,
    );
    const context = await builder.build({
      projectId: randomUUID(),
      conversationId: randomUUID(),
      scope: 'PAGE',
      targetPath: 'index.html',
      baseRevisionId: revisionId,
    });
    expect(context.files.map(file => file.path)).toEqual(['index.html', 'styles/global.css']);
    expect(context.allowedPaths.has('about.html')).toBe(false);
  });

  it.each([
    undefined,
    {},
    { inputTokens: 4875 },
    { inputTokens: 4875, outputTokens: 252 },
  ])('accepts optional provider usage %j without passing it to the revision commit', usage => {
    const changes = {
      summary: '已将页面中间的主标题改为“WAS： Night Say”。',
      operations: [{ type: 'upsert', path: 'index.html', content: '<h1>WAS： Night Say</h1>' }],
    };
    expect(changeValidator.validate({ ...changes, usage }, context)).toEqual(changes);
  });

  it.each([
    { operations: [] },
    { operations: [{ type: 'upsert', path: 'index.html' }] },
    { operations: [{ type: 'upsert', path: 'index.html', content: '<h1>New</h1>', unexpected: true }] },
    { unexpected: true },
    { usage: { inputTokens: '4875' } },
  ])('still rejects invalid changes or metadata: %j', overrides => {
    expect(() => changeValidator.validate({
      summary: '更新标题',
      operations: [{ type: 'upsert', path: 'index.html', content: '<h1>New</h1>' }],
      usage: { inputTokens: 4875, outputTokens: 252 },
      ...overrides,
    }, context)).toThrowError(expect.objectContaining({ code: 'MODEL_OUTPUT_INVALID' }));
  });

  it('rejects traversal and page-scope escape before revision commit', () => {
    expect(() => changeValidator.validate({
      summary: '危险修改',
      operations: [{ type: 'upsert', path: '../../.env', content: 'secret' }],
      usage: { inputTokens: 4875, outputTokens: 252 },
    }, context)).toThrowError(AppError);
    expect(() => changeValidator.validate({
      summary: '越权修改',
      operations: [{ type: 'upsert', path: 'about.html', content: '<h1>changed</h1>' }],
      usage: { inputTokens: 4875, outputTokens: 252 },
    }, context)).toThrowError(expect.objectContaining({ code: 'CHANGE_REJECTED' }));
  });
});
