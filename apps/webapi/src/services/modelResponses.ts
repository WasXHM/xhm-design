import type { ModelResponse } from '@xhm-design/contracts';
import { modelDebugCaptureEnabled } from '../config/env.js';
import { AppError } from '../errors/AppError.js';
import type { DesignTaskModel } from '../models/DesignTask.js';
import type { ModelResponseModel } from '../models/ModelResponse.js';
import type { ProviderResponseCapture } from '../providers/types.js';
import { designTaskRepository } from '../repositories/designTasks.js';
import { modelResponseRepository } from '../repositories/modelResponses.js';
import { modelResponseStore, type ModelResponseStore } from '../storage/ModelResponseStore.js';

export function serializeModelResponse(item: ModelResponseModel): ModelResponse {
  return {
    id: item.id, taskId: item.taskId, providerType: item.providerType, modelId: item.modelId,
    httpStatus: item.httpStatus, contentType: item.contentType, bodyHash: item.bodyHash,
    byteSize: Number(item.byteSize), storedByteSize: Number(item.storedByteSize), compression: item.compression,
    complete: item.complete, truncated: item.truncated, redacted: item.redacted, createdAt: item.createdAt.toISOString(),
  };
}

export function createModelResponseService(
  store: ModelResponseStore = modelResponseStore,
  repository = modelResponseRepository,
  enabled = modelDebugCaptureEnabled,
) {
  return {
    enabled,
    async capture(task: Pick<DesignTaskModel, 'id' | 'providerType' | 'modelId'>, response: ProviderResponseCapture) {
      if (!enabled) return;
      try {
        const blob = await store.putText(response.body);
        return await repository.create({
          ...blob, taskId: task.id, providerType: task.providerType, modelId: task.modelId,
          httpStatus: response.httpStatus, contentType: response.contentType, compression: 'gzip',
          complete: response.complete, truncated: response.truncated, redacted: response.redacted,
        });
      } catch (error) {
        console.error(JSON.stringify({ taskId: task.id, code: 'MODEL_DEBUG_STORAGE_FAILED', error: error instanceof Error ? error.name : 'UnknownError' }));
        throw new AppError(503, 'MODEL_DEBUG_STORAGE_FAILED', '模型响应调试记录保存失败，请检查存储空间和数据库；本次结果未写入项目。');
      }
    },
    async list(taskId: string) {
      if (!await designTaskRepository.get(taskId)) throw new AppError(404, 'TASK_NOT_FOUND', '设计任务不存在。');
      return { enabled, items: enabled ? (await repository.list(taskId)).map(serializeModelResponse) : [] };
    },
    async download(taskId: string, id: string) {
      if (!enabled) throw new AppError(404, 'MODEL_DEBUG_DISABLED', '模型响应调试存储未开启。');
      const response = await repository.get(taskId, id);
      if (!response) throw new AppError(404, 'MODEL_RESPONSE_NOT_FOUND', '模型响应调试记录不存在。');
      try { return await store.openText(response.bodyHash); } catch {
        throw new AppError(404, 'MODEL_RESPONSE_BODY_MISSING', '模型响应正文文件不存在，请检查调试存储目录或备份。');
      }
    },
    async downloadArchive(id: string) {
      const response = await repository.getById(id);
      if (!response) throw new AppError(404, 'MODEL_RESPONSE_NOT_FOUND', '响应存档不存在。');
      try { return await store.openText(response.bodyHash); } catch {
        throw new AppError(404, 'MODEL_RESPONSE_BODY_MISSING', '响应正文文件不存在，请检查存储目录或备份。');
      }
    },
  };
}

export const modelResponseService = createModelResponseService();
