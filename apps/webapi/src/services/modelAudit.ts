import { modelCallSchema, modelUsageSchema, modelUsageSummarySchema, type ModelAuditQuery, type ModelUsageSummary } from '@xhm-design/contracts';
import { AppError } from '../errors/AppError.js';
import type { DesignTaskModel } from '../models/DesignTask.js';
import type { ModelCallModel } from '../models/ModelCall.js';
import { emptyTokenUsage, responseMetadata } from '../providers/responseMetadata.js';
import { ProviderError, type ProviderAdapter, type ProviderRequest } from '../providers/types.js';
import { modelAuditRepository } from '../repositories/modelAudit.js';
import { modelResponseRepository } from '../repositories/modelResponses.js';
import { projectRepository } from '../repositories/projects.js';
import { modelResponseService, serializeModelResponse } from './modelResponses.js';

function numberOrNull(value: number | null) { return value === null ? null : Number(value); }
function serialize(item: ModelCallModel) {
  return modelCallSchema.parse({
    ...item.get({ plain: true }), startedAt: item.startedAt.toISOString(), finishedAt: item.finishedAt?.toISOString() ?? null,
    durationMs: numberOrNull(item.durationMs),
    usage: {
      inputTokens: numberOrNull(item.inputTokens), outputTokens: numberOrNull(item.outputTokens), totalTokens: numberOrNull(item.totalTokens),
      cachedInputTokens: numberOrNull(item.cachedInputTokens), cacheWriteTokens: numberOrNull(item.cacheWriteTokens),
      reasoningOutputTokens: numberOrNull(item.reasoningOutputTokens), totalTokensSource: item.totalTokensSource,
    },
  });
}
function summary(row: Record<string, unknown>): ModelUsageSummary {
  return modelUsageSummarySchema.parse(Object.fromEntries(Object.keys(modelUsageSummarySchema.shape).map(key => [key, Number(row[key])])));
}
async function auditWrite<T>(operation: () => Promise<T>): Promise<T> {
  try { return await operation(); } catch {
    throw new AppError(503, 'MODEL_AUDIT_STORAGE_FAILED', '模型调用日志保存失败，请检查数据库；本次结果未写入项目。');
  }
}

export function createModelAuditService(repository = modelAuditRepository, responses = modelResponseService) {
  return {
    async execute(task: DesignTaskModel, adapter: ProviderAdapter, input: Omit<ProviderRequest, 'onResponse'>) {
      const project = await projectRepository.requireProject(task.projectId);
      const startedAt = new Date();
      const call = await auditWrite(() => repository.create({
        taskId: task.id, projectId: task.projectId, conversationId: task.conversationId, projectName: project.name,
        providerId: task.providerId, providerType: task.providerType, providerName: task.providerName ?? '默认服务商', providerHost: task.providerHost,
        modelConfigId: task.modelConfigId, modelCatalogId: task.modelCatalogId, modelName: task.modelName ?? task.modelId.slice(0, 120), modelId: task.modelId,
        returnedModelId: null, upstreamRequestId: null, upstreamResponseId: null,
        status: 'RUNNING', httpStatus: null, errorCode: null, errorMessage: null, startedAt, finishedAt: null, durationMs: null,
        captureEnabled: responses.enabled, responseId: null, ...emptyTokenUsage,
      }));
      const finish = (values: Parameters<typeof repository.update>[1]) => auditWrite(() => repository.update(call.id, {
        ...values, finishedAt: new Date(), durationMs: Math.max(0, Date.now() - startedAt.getTime()),
      }));
      let receivedUsage = false;
      try {
        const result = await adapter.generateFileChanges({
          ...input,
          onResponse: async response => {
            // Usage is always persisted, even if body capture is disabled or the body write fails.
            receivedUsage = Boolean(response.usage);
            await auditWrite(() => repository.update(call.id, {
              httpStatus: response.httpStatus, ...response.usage,
              returnedModelId: response.returnedModelId ?? null, upstreamResponseId: response.upstreamResponseId ?? null,
              upstreamRequestId: response.upstreamRequestId ?? null,
            }));
            const archive = await responses.capture(task, response);
            if (archive) await auditWrite(() => repository.update(call.id, { responseId: archive.id }));
          },
        });
        const fallback = !receivedUsage && result.usage
          ? responseMetadata({ usage: { input_tokens: result.usage.inputTokens, output_tokens: result.usage.outputTokens } }).usage : {};
        await finish({ status: 'SUCCEEDED', ...fallback });
        return result;
      } catch (error) {
        const cancelled = input.signal.aborted || (error instanceof Error && error.name === 'AbortError');
        const known = error instanceof ProviderError || error instanceof AppError;
        await finish({
          status: cancelled ? 'CANCELLED' : 'FAILED',
          errorCode: cancelled ? 'CALL_CANCELLED' : known ? error.code : 'MODEL_CALL_FAILED',
          errorMessage: cancelled ? '调用已取消，未确认的 Token 用量可能仍由服务商计费。' : known ? error.message.slice(0, 500) : '模型调用失败，未取得有效结果。',
        });
        throw error;
      }
    },
    recoverInterrupted: () => repository.recoverInterrupted(),
    async list(query: ModelAuditQuery) {
      const result = await repository.list(query);
      return { items: result.items.map(item => serialize(item as ModelCallModel)), total: result.total, page: query.page, pageSize: query.pageSize, summary: summary(result.summary) };
    },
    async usage(query: ModelAuditQuery) {
      const result = await repository.list(query, true);
      return {
        items: result.items.map(item => modelUsageSchema.parse({ ...item, ...summary(item as Record<string, unknown>) })),
        total: result.total, page: query.page, pageSize: query.pageSize, summary: summary(result.summary),
      };
    },
    options: () => repository.options(),
    async detail(id: string) {
      const call = await repository.get(id);
      if (!call) throw new AppError(404, 'MODEL_CALL_NOT_FOUND', '模型调用记录不存在。');
      const response = call.responseId ? await modelResponseRepository.getById(call.responseId) : null;
      return { ...serialize(call), response: response ? serializeModelResponse(response) : null };
    },
    async download(id: string) {
      const call = await repository.get(id);
      if (!call) throw new AppError(404, 'MODEL_CALL_NOT_FOUND', '模型调用记录不存在。');
      if (!call.responseId) throw new AppError(404, 'MODEL_RESPONSE_NOT_CAPTURED', '此调用没有可下载的响应正文。');
      return responses.downloadArchive(call.responseId);
    },
  };
}
export const modelAuditService = createModelAuditService();
