import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { blobStorageRoot, env } from '../config/env.js';
import { AppError } from '../errors/AppError.js';

export class ModelSecrets {
  private keyPromise?: Promise<Buffer>;

  constructor(
    private readonly keyPath = join(blobStorageRoot, 'secrets', 'model-config.key'),
    private readonly configuredKey = env.MODEL_ENCRYPTION_KEY,
  ) {}

  private key() {
    this.keyPromise ??= this.loadKey().catch(error => {
      this.keyPromise = undefined;
      throw error;
    });
    return this.keyPromise;
  }

  private async loadKey() {
    if (this.configuredKey) return Buffer.from(this.configuredKey, 'base64');
    try {
      return this.validateKey(await readFile(this.keyPath));
    } catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error;
    }
    await mkdir(dirname(this.keyPath), { recursive: true, mode: 0o700 });
    try {
      await writeFile(this.keyPath, randomBytes(32), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST')) throw error;
    }
    return this.validateKey(await readFile(this.keyPath));
  }

  private validateKey(key: Buffer) {
    if (key.length !== 32) throw new AppError(503, 'MODEL_KEY_UNAVAILABLE', '模型密钥加密配置无效，请检查服务端密钥文件。');
    return key;
  }

  async encrypt(value: string, host: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', await this.key(), iv);
    cipher.setAAD(Buffer.from(host));
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), encrypted.toString('base64')].join('.');
  }

  async decrypt(value: string, host: string) {
    try {
      const [version, iv, tag, ciphertext, extra] = value.split('.');
      if (version !== 'v1' || !iv || !tag || !ciphertext || extra !== undefined) throw new Error('Invalid ciphertext');
      const decipher = createDecipheriv('aes-256-gcm', await this.key(), Buffer.from(iv, 'base64'));
      decipher.setAAD(Buffer.from(host));
      decipher.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]).toString('utf8');
    } catch {
      throw new AppError(503, 'MODEL_KEY_UNAVAILABLE', '无法读取已保存的 APIKey，请恢复服务端加密密钥或重新填写 APIKey。');
    }
  }
}

export const modelSecrets = new ModelSecrets();
