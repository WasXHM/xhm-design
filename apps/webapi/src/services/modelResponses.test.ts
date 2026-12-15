import { afterEach, describe, expect, it, vi } from 'vitest';
import { modelResponseRepository } from '../repositories/modelResponses.js';
import { ModelResponseStore } from '../storage/ModelResponseStore.js';
import { createModelResponseService } from './modelResponses.js';

const task = { id: 'a56c7d7c-5fc4-4a7a-8107-8416bde1a15f', providerType: 'openai', modelId: 'test-model' };
const response = { body: 'private model output', httpStatus: 200, contentType: 'text/plain', complete: true, truncated: false, redacted: false };
afterEach(() => vi.restoreAllMocks());

describe('model response capture policy', () => {
  it('does not write any storage or expose downloads when capture is disabled', async () => {
    const store = new ModelResponseStore('/unused-model-response-test');
    const write = vi.spyOn(store, 'putText');
    const insert = vi.spyOn(modelResponseRepository, 'create');
    const service = createModelResponseService(store, modelResponseRepository, false);
    await service.capture(task, response);
    expect(write).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    await expect(service.download(task.id, 'unused')).rejects.toMatchObject({ code: 'MODEL_DEBUG_DISABLED' });
  });
  it('never inserts an index pointing at a failed file write, and does not log model content', async () => {
    const store = new ModelResponseStore('/unused-model-response-test');
    vi.spyOn(store, 'putText').mockRejectedValue(new Error('private failure text'));
    const insert = vi.spyOn(modelResponseRepository, 'create');
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(createModelResponseService(store, modelResponseRepository, true).capture(task, response))
      .rejects.toMatchObject({ code: 'MODEL_DEBUG_STORAGE_FAILED' });
    expect(insert).not.toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain(response.body);
    expect(JSON.stringify(log.mock.calls)).not.toContain('private failure text');
  });
  it('reports a database indexing failure instead of silently losing the response association', async () => {
    const store = new ModelResponseStore('/unused-model-response-test');
    vi.spyOn(store, 'putText').mockResolvedValue({ bodyHash: 'a'.repeat(64), byteSize: 20, storedByteSize: 40 });
    vi.spyOn(modelResponseRepository, 'create').mockRejectedValue(new Error('database unavailable'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(createModelResponseService(store, modelResponseRepository, true).capture(task, response))
      .rejects.toMatchObject({ code: 'MODEL_DEBUG_STORAGE_FAILED' });
  });
});
