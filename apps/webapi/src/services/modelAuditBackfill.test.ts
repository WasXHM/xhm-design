import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModelCallModel } from '../models/ModelCall.js';
import type { ModelResponseModel } from '../models/ModelResponse.js';
import { ModelResponseStore } from '../storage/ModelResponseStore.js';
import { backfillModelAudit } from './modelAuditBackfill.js';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(path => rm(path, { recursive: true, force: true }))); });
async function fixture(body: string) {
  const root = await mkdtemp(join(tmpdir(), 'xhm-audit-backfill-'));
  roots.push(root);
  const store = new ModelResponseStore(root);
  const archive = { ...await store.putText(body), complete: true, truncated: false } as ModelResponseModel;
  const call = { id: randomUUID(), responseId: randomUUID(), returnedModelId: null, upstreamResponseId: null } as ModelCallModel;
  const repository = { legacyBatch: vi.fn().mockResolvedValueOnce([call]).mockResolvedValue([]), updateLegacyMetadata: vi.fn().mockResolvedValue([1]) };
  const responses = { getById: vi.fn().mockResolvedValue(archive) };
  return { store, archive, call, repository, responses };
}
describe('historical model usage backfill', () => {
  it('restores verified archived usage without changing the historical call outcome', async () => {
    const f = await fixture(JSON.stringify({ id: 'response-before-audit', model: 'model-returned', usage: { input_tokens: 70, output_tokens: 30, total_tokens: 100 } }));
    expect(await backfillModelAudit(f.repository, f.responses, f.store)).toEqual({ examined: 1, updated: 1, withoutUsage: 0, skipped: 0 });
    expect(f.repository.legacyBatch).toHaveBeenNthCalledWith(2, f.call.id);
    expect(f.repository.updateLegacyMetadata).toHaveBeenCalledWith(f.call.id, expect.objectContaining({ totalTokens: 100, totalTokensSource: 'reported', upstreamResponseId: 'response-before-audit', returnedModelId: 'model-returned' }));
    expect(f.repository.updateLegacyMetadata.mock.calls[0][1]).not.toHaveProperty('status');
    expect(f.repository.updateLegacyMetadata.mock.calls[0][1]).not.toHaveProperty('durationMs');
  });
  it('leaves unreported usage unknown', async () => {
    const f = await fixture('{"output":[]}');
    expect(await backfillModelAudit(f.repository, f.responses, f.store)).toMatchObject({ updated: 0, withoutUsage: 1 });
    expect(f.repository.updateLegacyMetadata).not.toHaveBeenCalled();
  });
  it('skips malformed JSON and truncated responses', async () => {
    const f = await fixture('<html>upstream error</html>');
    f.repository.legacyBatch.mockReset().mockResolvedValueOnce([f.call, { ...f.call, id: randomUUID() }]).mockResolvedValue([]);
    f.responses.getById.mockResolvedValueOnce(f.archive).mockResolvedValueOnce({ ...f.archive, truncated: true });
    expect(await backfillModelAudit(f.repository, f.responses, f.store)).toMatchObject({ updated: 0, skipped: 2 });
    expect(f.repository.updateLegacyMetadata).not.toHaveBeenCalled();
  });
  it('enforces the decoded byte limit even if the database size is wrong', async () => {
    const f = await fixture(JSON.stringify({ usage: { input_tokens: 10, output_tokens: 2 }, text: '中文长文本'.repeat(1000) }));
    f.archive.byteSize = 1;
    expect(await backfillModelAudit(f.repository, f.responses, f.store, 100)).toMatchObject({ updated: 0, skipped: 1 });
    expect(f.repository.updateLegacyMetadata).not.toHaveBeenCalled();
  });
  it('rejects mismatched archive integrity and missing files', async () => {
    const f = await fixture('{"usage":{"total_tokens":12}}');
    f.repository.legacyBatch.mockReset().mockResolvedValueOnce([f.call, { ...f.call, id: randomUUID() }]).mockResolvedValue([]);
    f.responses.getById.mockResolvedValueOnce({ ...f.archive, byteSize: f.archive.byteSize + 1 }).mockResolvedValueOnce({ ...f.archive, bodyHash: '0'.repeat(64) });
    expect(await backfillModelAudit(f.repository, f.responses, f.store)).toMatchObject({ updated: 0, skipped: 2 });
    expect(f.repository.updateLegacyMetadata).not.toHaveBeenCalled();
  });
});
