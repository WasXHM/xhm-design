import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ModelSecrets } from './modelSecrets.js';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(path => rm(path, { recursive: true, force: true }))); });

describe('model credential storage', () => {
  it('persists a private encryption key and decrypts after restarting the service', async () => {
    const root = await mkdtemp(join(tmpdir(), 'xhm-model-key-'));
    roots.push(root);
    const path = join(root, 'secrets', 'model-config.key');
    const secrets = new ModelSecrets(path, '');
    const encrypted = await secrets.encrypt('test-api-secret', 'https://example.test/v1');
    expect(encrypted).not.toContain('test-api-secret');
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(await new ModelSecrets(path, '').decrypt(encrypted, 'https://example.test/v1')).toBe('test-api-secret');
  });
  it('binds ciphertext to its Host and fails closed on a wrong encryption key', async () => {
    const secrets = new ModelSecrets('', randomBytes(32).toString('base64'));
    const encrypted = await secrets.encrypt('test-api-secret', 'https://example.test/v1');
    await expect(secrets.decrypt(encrypted, 'https://different.test/v1')).rejects.toMatchObject({ code: 'MODEL_KEY_UNAVAILABLE' });
    await expect(new ModelSecrets('', randomBytes(32).toString('base64')).decrypt(encrypted, 'https://example.test/v1')).rejects.toMatchObject({ code: 'MODEL_KEY_UNAVAILABLE' });
    expect(await secrets.encrypt('test-api-secret', 'https://example.test/v1')).not.toBe(encrypted);
  });
});
