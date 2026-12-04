import { describe, expect, it, vi } from 'vitest';
import { changeValidator } from '../services/changeValidator.js';
import { MockProvider } from './MockProvider.js';
import { OpenAIProvider } from './OpenAIProvider.js';
import { ProviderError, type ProviderRequest } from './types.js';

function request(overrides: Partial<ProviderRequest> = {}): ProviderRequest {
  return {
    instruction: '把标题改得更安静',
    scope: { type: 'PAGE', targetPath: 'index.html' },
    files: [{
      path: 'index.html',
      content: '<!doctype html><html><head><title>旧标题</title></head><body><h1>首页</h1></body></html>',
      hash: 'a'.repeat(64),
    }],
    projectFileManifest: [{ path: 'index.html', byteSize: 90 }],
    recentMessages: [],
    signal: new AbortController().signal,
    ...overrides,
  };
}

describe('MockProvider', () => {
  it('returns a deterministic full-file change without writing storage', async () => {
    const provider = new MockProvider('mock-test', 0);
    const result = await provider.generateFileChanges(request());
    expect(result.operations).toHaveLength(1);
    expect(result.operations[0]).toMatchObject({ type: 'upsert', path: 'index.html' });
    expect(result.operations[0]?.type === 'upsert' && result.operations[0].content).toContain('把标题改得更安静');
  });

  it('honors cancellation', async () => {
    const controller = new AbortController();
    const provider = new MockProvider('mock-test', 100);
    const pending = provider.generateFileChanges(request({ signal: controller.signal }));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('OpenAIProvider', () => {
  it('passes Responses changes with usage metadata through downstream validation', async () => {
    const fetchImplementation = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.text.format).toMatchObject({ type: 'json_schema', strict: true });
      return new Response(JSON.stringify({
        status: 'completed',
        output: [{
          type: 'message',
          content: [{
            type: 'output_text',
            text: JSON.stringify({
              summary: '更新首页标题',
              operations: [{ type: 'upsert', path: 'index.html', content: '<h1>安静</h1>' }],
            }),
          }],
        }],
        usage: { input_tokens: 50, output_tokens: 20 },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
    const provider = new OpenAIProvider('model-test', 'secret', 'https://example.test/v1/', 5_000, 2_000, fetchImplementation);
    const result = await provider.generateFileChanges(request());
    expect(result.summary).toBe('更新首页标题');
    expect(result.usage).toEqual({ inputTokens: 50, outputTokens: 20 });
    expect(changeValidator.validate(result, {
      scope: { type: 'PAGE', targetPath: 'index.html' },
      files: [],
      projectFileManifest: [],
      recentMessages: [],
      allowedPaths: new Set(['index.html']),
    })).toEqual({
      summary: '更新首页标题',
      operations: [{ type: 'upsert', path: 'index.html', content: '<h1>安静</h1>' }],
    });
    expect(fetchImplementation).toHaveBeenCalledOnce();
  });

  it('normalizes rate limits without exposing an upstream body', async () => {
    const fetchImplementation = vi.fn(async () => new Response('sensitive upstream body', { status: 429 })) as typeof fetch;
    const provider = new OpenAIProvider('model-test', 'secret', 'https://example.test/v1', 5_000, 2_000, fetchImplementation);
    await expect(provider.generateFileChanges(request())).rejects.toEqual(
      expect.objectContaining<Partial<ProviderError>>({ code: 'RATE_LIMITED', status: 429, retryable: true }),
    );
  });

  it('fails closed when no server-side key is configured', async () => {
    const provider = new OpenAIProvider('model-test', undefined, 'https://example.test/v1', 5_000, 2_000);
    await expect(provider.generateFileChanges(request())).rejects.toEqual(
      expect.objectContaining<Partial<ProviderError>>({ code: 'MODEL_PROVIDER_UNAVAILABLE' }),
    );
  });
});
