import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { ProjectModel } from '../models/Project.js';
import { DesignTaskModel } from '../models/DesignTask.js';
import { ModelCallModel } from '../models/ModelCall.js';
import { modelAuditRepository } from '../repositories/modelAudit.js';
import { projectRepository } from '../repositories/projects.js';
import { ProviderError, type ProviderAdapter, type ProviderRequest } from '../providers/types.js';
import { responseMetadata } from '../providers/responseMetadata.js';
import { createModelAuditService } from './modelAudit.js';
import { createModelResponseService, modelResponseService } from './modelResponses.js';
import { modelResponseStore } from '../storage/ModelResponseStore.js';
import { AppError } from '../errors/AppError.js';

afterEach(() => vi.restoreAllMocks());
function setup() {
  vi.spyOn(projectRepository, 'requireProject').mockResolvedValue(ProjectModel.build({ name: 'audit-project' }));
  const create = vi.spyOn(modelAuditRepository, 'create').mockImplementation(async input => ModelCallModel.build(input));
  const update = vi.spyOn(modelAuditRepository, 'update').mockResolvedValue();
  const capture = vi.spyOn(modelResponseService, 'capture').mockResolvedValue(undefined);
  const task = DesignTaskModel.build({ id: randomUUID(), projectId: randomUUID(), conversationId: randomUUID(), userMessageId: randomUUID(), scope: 'PROJECT', baseRevisionId: randomUUID(), status: 'RUNNING', providerType: 'openai', modelId: 'test-model' });
  const request: ProviderRequest = { instruction: 'test', scope: { type: 'PROJECT' }, files: [], projectFileManifest: [], recentMessages: [], signal: new AbortController().signal };
  return { task, request, create, update, capture, service: createModelAuditService() };
}
const result = { summary: 'test', operations: [{ type: 'upsert' as const, path: 'index.html', content: '<h1>test</h1>' }] };
const adapter = (generateFileChanges: ProviderAdapter['generateFileChanges']): ProviderAdapter => ({ providerType: 'openai', configured: true, modelId: 'test-model', generateFileChanges });

describe('durable model call audit', () => {
  it('keeps usage when body capture is disabled and completes before returning the candidate', async () => {
    const { task, request, update } = setup();
    const storeWrite = vi.spyOn(modelResponseStore, 'putText');
    const service = createModelAuditService(modelAuditRepository, createModelResponseService(undefined, undefined, false));
    const provider = adapter(async input => {
      await input.onResponse?.({ body: '{}', httpStatus: 200, contentType: 'application/json', complete: true, truncated: false, redacted: false, ...responseMetadata({ usage: { input_tokens: 10, output_tokens: 2 } }) });
      return result;
    });
    expect(await service.execute(task, provider, request)).toEqual(result);
    expect(update).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ totalTokens: 12 }));
    expect(update).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ status: 'SUCCEEDED', finishedAt: expect.any(Date) }));
    expect(storeWrite).not.toHaveBeenCalled();
  });
  it('records connection failures with unknown usage and a safe error message', async () => {
    const { task, request, update, create, service } = setup();
    await expect(service.execute(task, adapter(async () => { throw new Error('private upstream text'); }), request)).rejects.toThrow('private upstream text');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ inputTokens: null, totalTokens: null }));
    expect(update).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ status: 'FAILED', errorCode: 'MODEL_CALL_FAILED' }));
    expect(JSON.stringify(update.mock.calls)).not.toContain('private upstream text');
  });
  it('preserves usage from invalid output and records the provider failure', async () => {
    const { task, request, update, service } = setup();
    await expect(service.execute(task, adapter(async input => {
      await input.onResponse?.({ body: '{}', httpStatus: 200, contentType: null, complete: true, truncated: false, redacted: false, ...responseMetadata({ usage: { input_tokens: 30, output_tokens: 5 } }) });
      throw new ProviderError(422, 'MODEL_OUTPUT_INVALID', '无效输出');
    }), request)).rejects.toMatchObject({ code: 'MODEL_OUTPUT_INVALID' });
    expect(update).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ totalTokens: 35 }));
    expect(update).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ status: 'FAILED', errorCode: 'MODEL_OUTPUT_INVALID' }));
  });
  it('records cancellation and stops outbound work if the audit insert fails', async () => {
    const { task, request, update, create, service } = setup();
    await expect(service.execute(task, adapter(async () => { throw new DOMException('cancelled', 'AbortError'); }), request)).rejects.toMatchObject({ name: 'AbortError' });
    expect(update).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ status: 'CANCELLED' }));
    create.mockRejectedValue(new Error('database error'));
    const generate = vi.fn(async () => result);
    await expect(service.execute(task, adapter(generate), request)).rejects.toMatchObject({ code: 'MODEL_AUDIT_STORAGE_FAILED' });
    expect(generate).not.toHaveBeenCalled();
  });
  it('retains reported usage when response archive storage fails', async () => {
    const { task, request, update, capture, service } = setup();
    capture.mockRejectedValue(new AppError(503, 'MODEL_DEBUG_STORAGE_FAILED', '响应存档保存失败'));
    await expect(service.execute(task, adapter(async input => {
      await input.onResponse?.({ body: '{}', httpStatus: 200, contentType: null, complete: true, truncated: false, redacted: false, ...responseMetadata({ usage: { input_tokens: 10, output_tokens: 2 } }) });
      return result;
    }), request)).rejects.toMatchObject({ code: 'MODEL_DEBUG_STORAGE_FAILED' });
    expect(update).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ totalTokens: 12 }));
    expect(update).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ status: 'FAILED', errorCode: 'MODEL_DEBUG_STORAGE_FAILED' }));
    expect(update.mock.calls.some(([, values]) => values.status === 'SUCCEEDED')).toBe(false);
  });
  it('does not return a candidate if completing the audit record fails', async () => {
    const { task, request, update, service } = setup();
    update.mockRejectedValueOnce(new Error('private database details'));
    await expect(service.execute(task, adapter(async () => result), request)).rejects.toMatchObject({ code: 'MODEL_AUDIT_STORAGE_FAILED' });
    expect(update).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ status: 'FAILED', errorCode: 'MODEL_AUDIT_STORAGE_FAILED' }));
    expect(JSON.stringify(update.mock.calls)).not.toContain('private database details');
  });
});
