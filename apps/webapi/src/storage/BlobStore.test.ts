import { mkdtemp, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { LocalBlobStore } from './BlobStore.js';

describe('LocalBlobStore', () => {
  it('stores content by SHA-256 and deduplicates repeated writes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'xhm-blob-store-'));
    const store = new LocalBlobStore(root);
    const first = await store.putText('同一份不可变内容');
    const second = await store.putText('同一份不可变内容');

    expect(second).toEqual(first);
    expect(first.hash).toMatch(/^[a-f0-9]{64}$/);
    await expect(readFile(join(root, 'blobs', first.hash.slice(0, 2), first.hash), 'utf8'))
      .resolves.toBe('同一份不可变内容');
  });
});
