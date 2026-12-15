import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ModelResponseStore } from './ModelResponseStore.js';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(path => rm(path, { recursive: true, force: true }))); });

describe('model response archive', () => {
  it('losslessly compresses multi-megabyte UTF-8 text, publishes privately, and streams it back', async () => {
    const root = await mkdtemp(join(tmpdir(), 'xhm-response-'));
    roots.push(root);
    const store = new ModelResponseStore(root);
    const body = '这是长文本模型响应 🌈\n<div>HTML、JSON 和换行均保留</div>\r\n'.repeat(60_000);
    const saved = await store.putText(body);
    expect(saved.byteSize).toBe(Buffer.byteLength(body));
    expect(saved.byteSize).toBeGreaterThan(1024 * 1024);
    expect(saved.storedByteSize).toBeLessThan(saved.byteSize / 10);
    expect(saved.bodyHash).toBe(createHash('sha256').update(body).digest('hex'));
    const path = join(root, saved.bodyHash.slice(0, 2), `${saved.bodyHash}.txt.gz`);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    const chunks: Buffer[] = [];
    for await (const chunk of await store.openText(saved.bodyHash)) chunks.push(Buffer.from(chunk));
    expect(Buffer.concat(chunks).toString('utf8')).toBe(body);
    expect(await store.putText(body)).toEqual(saved);
    expect(await readdir(join(root, saved.bodyHash.slice(0, 2)))).toEqual([`${saved.bodyHash}.txt.gz`]);
    await expect(store.openText('../private')).rejects.toThrow('Invalid model response hash');
  });
});
