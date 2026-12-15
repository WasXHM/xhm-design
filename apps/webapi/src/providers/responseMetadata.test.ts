import { describe, expect, it, vi } from 'vitest';
import { responseMetadata } from './responseMetadata.js';
import { OpenAIProvider } from './OpenAIProvider.js';

describe('response usage extraction', () => {
  it('keeps reported totals, cache details and reasoning without adding details twice', () => {
    expect(responseMetadata({ id: 'resp_1', model: 'actual-model', usage: {
      input_tokens: 100, output_tokens: 40, total_tokens: 140,
      input_tokens_details: { cached_tokens: 60, cache_write_tokens: 20 }, output_tokens_details: { reasoning_tokens: 10 },
    } })).toEqual({ upstreamResponseId: 'resp_1', returnedModelId: 'actual-model', usage: {
      inputTokens: 100, outputTokens: 40, totalTokens: 140, cachedInputTokens: 60, cacheWriteTokens: 20,
      reasoningOutputTokens: 10, totalTokensSource: 'reported',
    } });
  });
  it('distinguishes zero from unknown and only derives totals from both counts', () => {
    expect(responseMetadata({ usage: { input_tokens: 0, output_tokens: 0 } }).usage).toMatchObject({ totalTokens: 0, totalTokensSource: 'calculated' });
    expect(responseMetadata({ usage: { input_tokens: 5 } }).usage).toMatchObject({ inputTokens: 5, outputTokens: null, totalTokens: null, totalTokensSource: 'unavailable' });
    expect(responseMetadata({ usage: { input_tokens: -1, output_tokens: '4', total_tokens: Number.MAX_SAFE_INTEGER + 1 } }).usage).toMatchObject({ inputTokens: null, outputTokens: null, totalTokens: null });
    expect(responseMetadata({ usage: { prompt_tokens: 10, completion_tokens: 2 } }).usage.totalTokens).toBe(12);
    expect(responseMetadata(null).usage.inputTokens).toBeNull();
  });
  it('captures usage and safe upstream identifiers even when the returned changes are invalid', async () => {
    const onResponse = vi.fn(async () => undefined);
    const provider = new OpenAIProvider('requested-model', 'fixture-secret', 'https://example.test/v1', 5000, 2000,
      vi.fn(async () => new Response(JSON.stringify({ id: 'resp_fixture-secret', model: 'returned-model', output_text: '{}', usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 } }), { headers: { 'x-request-id': 'req_fixture-secret' } })) as typeof fetch);
    await expect(provider.generateFileChanges({ instruction: 'test', scope: { type: 'PROJECT' }, files: [], projectFileManifest: [], recentMessages: [], signal: new AbortController().signal, onResponse })).rejects.toMatchObject({ code: 'MODEL_OUTPUT_INVALID' });
    expect(onResponse).toHaveBeenCalledWith(expect.objectContaining({ usage: expect.objectContaining({ totalTokens: 120 }), returnedModelId: 'returned-model', upstreamRequestId: `req_${'*'.repeat(14)}` }));
    expect(JSON.stringify(onResponse.mock.calls)).not.toContain('fixture-secret');
  });
});
