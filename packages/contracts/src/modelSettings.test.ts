import { describe, expect, it } from 'vitest';
import { createAiProviderSchema, createDesignTaskSchema, providerHostSchema, saveAiModelSchema, updateAiProviderSchema } from './index.js';

describe('model settings contracts', () => {
  it('normalizes equivalent hosts and trims provider inputs', () => {
    expect(createAiProviderSchema.parse({ name: ' Provider ', host: ' https://EXAMPLE.test:443/v1/// ', apiKey: ' test-key ' }))
      .toEqual({ name: 'Provider', host: 'https://example.test/v1', apiKey: 'test-key' });
  });
  it.each(['file:///etc/passwd', 'https://user:pass@example.test/v1', 'https://example.test/v1?api_key=secret', 'https://example.test/#secret'])('rejects unsafe or credential-bearing Host %s', host => {
    expect(providerHostSchema.safeParse(host).success).toBe(false);
  });
  it('allows a retained key only on update, and rejects header injection', () => {
    const input = { name: 'Provider', host: 'http://localhost:8080/v1' };
    expect(createAiProviderSchema.safeParse(input).success).toBe(false);
    expect(updateAiProviderSchema.safeParse(input).success).toBe(true);
    expect(updateAiProviderSchema.safeParse({ ...input, apiKey: '' }).success).toBe(false);
    expect(createAiProviderSchema.safeParse({ ...input, apiKey: 'key\r\nX-Test: injected' }).success).toBe(false);
  });
  it('accepts a selected configuration but rejects client-supplied credentials in tasks', () => {
    const input = {
      baseRevisionId: 'a56c7d7c-5fc4-4a7a-8107-8416bde1a15f',
      modelConfigId: 'b56c7d7c-5fc4-4a7a-8107-8416bde1a15f',
      instruction: '更新页面', scope: { type: 'PROJECT' },
    };
    expect(createDesignTaskSchema.safeParse(input).success).toBe(true);
    expect(createDesignTaskSchema.safeParse({ ...input, modelConfigId: null }).success).toBe(true);
    expect(createDesignTaskSchema.safeParse({ ...input, apiKey: 'secret' }).success).toBe(false);
    expect(saveAiModelSchema.safeParse({ name: 'Model', modelId: 'invalid model id' }).success).toBe(false);
  });
});
