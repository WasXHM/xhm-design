import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { link, mkdir, open, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, pipeline as streamPipeline } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip, createGunzip } from 'node:zlib';
import { blobStorageRoot } from '../config/env.js';

// Kept outside the project BlobStore: raw model output is never a preview/export asset.
export class ModelResponseStore {
  constructor(private readonly root = join(blobStorageRoot, 'model-responses')) {}

  private path(hash: string) {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('Invalid model response hash');
    return join(this.root, hash.slice(0, 2), `${hash}.txt.gz`);
  }

  async putText(body: string) {
    const hash = createHash('sha256').update(body, 'utf8').digest('hex');
    const byteSize = Buffer.byteLength(body, 'utf8');
    const directory = join(this.root, hash.slice(0, 2));
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const temporary = join(directory, `.pending-${randomUUID()}`);
    try {
      await pipeline(Readable.from([body]), createGzip(), createWriteStream(temporary, { flags: 'wx', mode: 0o600 }));
      const file = await open(temporary, 'r');
      try { await file.sync(); } finally { await file.close(); }
      try { await link(temporary, this.path(hash)); } catch (error) {
        if (!(error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST')) throw error;
      }
      return { bodyHash: hash, byteSize, storedByteSize: (await stat(this.path(hash))).size };
    } finally {
      await unlink(temporary).catch(() => undefined);
    }
  }

  async openText(hash: string) {
    const path = this.path(hash);
    await stat(path);
    const decoded = createGunzip();
    // pipeline forwards file/decompression errors and destroys both streams on disconnect.
    streamPipeline(createReadStream(path), decoded, () => undefined);
    return decoded;
  }
}

export const modelResponseStore = new ModelResponseStore();
