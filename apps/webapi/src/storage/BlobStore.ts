import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, link, mkdir, open, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { blobStorageRoot } from '../config/env.js';

export type StoredBlob = { hash: string; byteSize: number };

export class LocalBlobStore {
  constructor(private readonly root = blobStorageRoot) {}

  private blobPath(hash: string) {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('Invalid blob hash');
    return join(this.root, 'blobs', hash.slice(0, 2), hash);
  }

  async putBytes(buffer: Buffer): Promise<StoredBlob> {
    const hash = createHash('sha256').update(buffer).digest('hex');
    const destination = this.blobPath(hash);
    try {
      await access(destination);
      return { hash, byteSize: buffer.byteLength };
    } catch {
      // Continue with an immutable write.
    }

    const temporaryDirectory = join(this.root, 'tmp');
    await mkdir(temporaryDirectory, { recursive: true });
    await mkdir(join(this.root, 'blobs', hash.slice(0, 2)), { recursive: true });
    const temporaryPath = join(temporaryDirectory, `blob-${randomUUID()}`);
    const handle = await open(temporaryPath, 'wx', 0o600);
    try {
      await handle.writeFile(buffer);
      await handle.sync();
    } finally {
      await handle.close();
    }

    try {
      await link(temporaryPath, destination);
    } catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST')) throw error;
    } finally {
      await unlink(temporaryPath).catch(() => undefined);
    }
    return { hash, byteSize: buffer.byteLength };
  }

  putText(content: string) {
    return this.putBytes(Buffer.from(content, 'utf8'));
  }

  getBuffer(hash: string) {
    return readFile(this.blobPath(hash));
  }

  getStream(hash: string) {
    return createReadStream(this.blobPath(hash));
  }
}

export const blobStore = new LocalBlobStore();
