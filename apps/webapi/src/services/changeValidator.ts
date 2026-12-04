import type { CandidateFileChanges } from '@xhm-design/contracts';
import { AppError } from '../errors/AppError.js';
import { providerResultSchema } from '../providers/types.js';
import { assertTextPath, normalizeProjectPath } from '../storage/pathGuard.js';
import type { DesignTaskContext } from './contextBuilder.js';

const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;

export const changeValidator = {
  validate(candidate: unknown, context: DesignTaskContext): CandidateFileChanges {
    const parsed = providerResultSchema.safeParse(candidate);
    if (!parsed.success) {
      throw new AppError(422, 'MODEL_OUTPUT_INVALID', '模型返回的文件变更不符合协议。');
    }

    const operationPaths = new Set<string>();
    const operations = parsed.data.operations.map(operation => {
      let path: string;
      try {
        path = normalizeProjectPath(operation.path);
        assertTextPath(path);
      } catch {
        throw new AppError(422, 'CHANGE_REJECTED', `模型尝试写入不允许的路径：${operation.path}`);
      }
      if (operationPaths.has(path)) {
        throw new AppError(422, 'CHANGE_REJECTED', `模型对同一路径提交了重复操作：${path}`);
      }
      operationPaths.add(path);
      if (context.scope.type === 'PAGE' && !context.allowedPaths.has(path)) {
        throw new AppError(422, 'CHANGE_REJECTED', `模型变更超出当前页面授权范围：${path}`);
      }
      if (operation.type === 'upsert' && Buffer.byteLength(operation.content, 'utf8') > MAX_TEXT_FILE_BYTES) {
        throw new AppError(413, 'CONTENT_TOO_LARGE', `模型生成的文件 ${path} 超过大小限制。`);
      }
      return operation.type === 'upsert'
        ? { type: 'upsert' as const, path, content: operation.content }
        : { type: 'delete' as const, path };
    });

    return { summary: parsed.data.summary, operations };
  },
};
