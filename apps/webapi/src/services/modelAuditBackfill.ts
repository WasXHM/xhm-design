import { createHash } from 'node:crypto';
import { responseMetadata } from '../providers/responseMetadata.js';
import { modelAuditRepository } from '../repositories/modelAudit.js';
import { modelResponseRepository } from '../repositories/modelResponses.js';
import { modelResponseStore } from '../storage/ModelResponseStore.js';

// One archive at a time; the SQL migration never decompresses long response bodies.
export async function backfillModelAudit(
  repository: Pick<typeof modelAuditRepository, 'legacyBatch' | 'updateLegacyMetadata'> = modelAuditRepository,
  responses: Pick<typeof modelResponseRepository, 'getById'> = modelResponseRepository,
  store: Pick<typeof modelResponseStore, 'openText'> = modelResponseStore,
  maxBytes = 64 * 1024 * 1024,
) {
  const counts = { examined: 0, updated: 0, withoutUsage: 0, skipped: 0 };
  let afterId = '';
  for (;;) {
    const calls = await repository.legacyBatch(afterId);
    if (calls.length === 0) break;
    for (const call of calls) {
      afterId = call.id;
      counts.examined++;
      const archive = call.responseId ? await responses.getById(call.responseId) : null;
      if (!archive || !archive.complete || archive.truncated || Number(archive.byteSize) > maxBytes) {
        counts.skipped++;
        continue;
      }
      let metadata: ReturnType<typeof responseMetadata>;
      try {
        const stream = await store.openText(archive.bodyHash);
        const chunks: Buffer[] = [];
        const hash = createHash('sha256');
        let bytes = 0;
        for await (const chunk of stream) {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          bytes += buffer.length;
          if (bytes > maxBytes) throw new Error('Archive exceeds backfill limit');
          hash.update(buffer);
          chunks.push(buffer);
        }
        if (bytes !== Number(archive.byteSize) || hash.digest('hex') !== archive.bodyHash) throw new Error('Archive integrity mismatch');
        metadata = responseMetadata(JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '')));
      } catch {
        // Keep missing/corrupt/incomplete history explicitly unknown. Never print its body.
        counts.skipped++;
        continue;
      }
      if (metadata.usage.inputTokens === null && metadata.usage.outputTokens === null && metadata.usage.totalTokens === null) {
        counts.withoutUsage++;
        continue;
      }
      const [updated] = await repository.updateLegacyMetadata(call.id, {
        ...metadata.usage,
        returnedModelId: call.returnedModelId ?? metadata.returnedModelId,
        upstreamResponseId: call.upstreamResponseId ?? metadata.upstreamResponseId,
      });
      counts.updated += updated;
    }
  }
  return counts;
}
