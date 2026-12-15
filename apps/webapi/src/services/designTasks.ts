import {
  modelStreamProgressSchema,
  type CreateDesignTaskInput,
  type CreateDesignTaskResponse,
  type ConversationMessage,
  type DesignTask,
  type DesignTaskStatus,
} from '@xhm-design/contracts';
import { z } from 'zod';
import { AppError } from '../errors/AppError.js';
import type { DesignTaskModel } from '../models/DesignTask.js';
import { providerRegistry, ProviderRegistry } from '../providers/ProviderRegistry.js';
import { ProviderError, type ProviderAdapter } from '../providers/types.js';
import { designTaskRepository } from '../repositories/designTasks.js';
import { projectRepository } from '../repositories/projects.js';
import { normalizeProjectPath } from '../storage/pathGuard.js';
import { changeValidator } from './changeValidator.js';
import { contextBuilder, type ContextBuilder } from './contextBuilder.js';
import { revisionService, type RevisionService } from './revisions.js';
import { modelSettingsService } from './modelSettings.js';
import { modelAuditService } from './modelAudit.js';
import { env } from '../config/env.js';

const idempotencyKeySchema = z.string().trim().min(1).max(160);
const activeStatuses: DesignTaskStatus[] = ['QUEUED', 'RUNNING', 'VALIDATING', 'COMMITTING'];

function serializeTask(task: DesignTaskModel): DesignTask {
  return {
    streamEvents: [],
    id: task.id,
    projectId: task.projectId,
    conversationId: task.conversationId,
    scope: task.scope,
    targetPath: task.targetPath,
    baseRevisionId: task.baseRevisionId,
    resultRevisionId: task.resultRevisionId,
    status: task.status,
    providerType: task.providerType,
    modelId: task.modelId,
    modelConfigId: task.modelConfigId,
    providerName: task.providerName,
    providerHost: task.providerHost,
    errorCode: task.errorCode,
    summary: task.summary,
    cancelRequestedAt: task.cancelRequestedAt?.toISOString() ?? null,
    startedAt: task.startedAt?.toISOString() ?? null,
    finishedAt: task.finishedAt?.toISOString() ?? null,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
  };
}

function terminalEvent(status: DesignTaskStatus) {
  if (status === 'SUCCEEDED') return 'task.completed';
  if (status === 'CANCELLED') return 'task.cancelled';
  if (status === 'CONFLICT') return 'task.conflict';
  return 'task.failed';
}

function publicFailure(error: unknown) {
  if (error instanceof ProviderError) return { code: error.code, message: error.message };
  if (error instanceof AppError) return { code: error.code, message: error.message };
  return { code: 'INTERNAL_ERROR', message: '设计任务执行失败，项目文件未发生变化。' };
}

export class DesignTaskExecutor {
  private readonly active = new Map<string, { controller: AbortController; promise: Promise<void> }>();

  constructor(
    private readonly registry: ProviderRegistry = providerRegistry,
    private readonly contexts: ContextBuilder = contextBuilder,
    private readonly revisions: RevisionService = revisionService,
  ) {}

  schedule(taskId: string, adapter?: ProviderAdapter) {
    setImmediate(() => {
      if (this.active.has(taskId)) return;
      const controller = new AbortController();
      const promise = this.execute(taskId, controller, adapter)
        .catch(error => console.error(JSON.stringify({ taskId, error: error instanceof Error ? error.name : 'UnknownError' })))
        .finally(() => this.active.delete(taskId));
      this.active.set(taskId, { controller, promise });
    });
  }

  cancel(taskId: string) {
    this.active.get(taskId)?.controller.abort();
  }

  async recoverInterruptedTasks() {
    await modelAuditService.recoverInterrupted();
    const tasks = await designTaskRepository.listActive();
    for (const task of tasks) {
      const finishedAt = new Date();
      await designTaskRepository.update(task.id, {
        status: 'FAILED',
        errorCode: 'TASK_INTERRUPTED',
        finishedAt,
      });
      await designTaskRepository.addEvent(task.id, 'task.failed', {
        taskId: task.id,
        status: 'FAILED',
        errorCode: 'TASK_INTERRUPTED',
        message: '服务重启中断了任务，项目文件未发生变化。',
      });
      await designTaskRepository.addMessage(
        task.conversationId,
        'system-event',
        '服务重启中断了任务，项目文件未发生变化。',
        task.id,
      );
    }
    return tasks.length;
  }

  async shutdown() {
    const running = [...this.active.values()];
    for (const item of running) item.controller.abort();
    await Promise.allSettled(running.map(item => item.promise));
  }

  private async transition(taskId: string, status: DesignTaskStatus, values: Parameters<typeof designTaskRepository.update>[1] = {}) {
    const task = await designTaskRepository.update(taskId, { ...values, status });
    await designTaskRepository.addEvent(taskId, 'task.status', { taskId, status });
    return task;
  }

  private async assertNotCancelled(taskId: string, signal: AbortSignal) {
    if (signal.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
    const latest = await designTaskRepository.get(taskId);
    if (latest?.cancelRequestedAt) throw new DOMException('The operation was aborted.', 'AbortError');
  }

  private async finishCancelled(task: DesignTaskModel) {
    if (designTaskRepository.isTerminal(task.status)) return;
    const finishedAt = new Date();
    await designTaskRepository.update(task.id, { status: 'CANCELLED', errorCode: null, finishedAt });
    await designTaskRepository.addEvent(task.id, 'task.cancelled', {
      taskId: task.id,
      status: 'CANCELLED',
      message: '任务已取消，项目文件未发生变化。',
    });
    await designTaskRepository.addMessage(
      task.conversationId,
      'system-event',
      '任务已取消，项目文件未发生变化。',
      task.id,
    );
  }

  private async finishFailure(task: DesignTaskModel, error: unknown) {
    const failure = publicFailure(error);
    const status: DesignTaskStatus = failure.code === 'REVISION_CONFLICT' ? 'CONFLICT' : 'FAILED';
    const finishedAt = new Date();
    await designTaskRepository.update(task.id, { status, errorCode: failure.code, finishedAt });
    await designTaskRepository.addEvent(task.id, terminalEvent(status), {
      taskId: task.id,
      status,
      errorCode: failure.code,
      message: failure.message,
    });
    await designTaskRepository.addMessage(task.conversationId, 'system-event', failure.message, task.id);
  }

  private async execute(taskId: string, controller: AbortController, selectedAdapter?: ProviderAdapter) {
    let task = await designTaskRepository.get(taskId);
    if (!task || task.status !== 'QUEUED') return;
    try {
      await this.assertNotCancelled(taskId, controller.signal);
      task = await this.transition(taskId, 'RUNNING', { startedAt: new Date() });
      await designTaskRepository.addEvent(taskId, 'task.progress', {
        taskId,
        message: '正在组装基线版本与页面上下文',
      });
      const context = await this.contexts.build(task);
      await this.assertNotCancelled(taskId, controller.signal);

      const adapter = selectedAdapter ?? this.registry.getSelected();
      const userMessageId = task.userMessageId;
      let progressWrites = Promise.resolve();
      const candidate = await modelAuditService.execute(task, adapter, {
        instruction: (await designTaskRepository.messagesForConversation(task.conversationId))
          .find(message => message.id === userMessageId)?.content ?? '',
        scope: context.scope,
        files: context.files,
        projectFileManifest: context.projectFileManifest,
        recentMessages: context.recentMessages,
        signal: controller.signal,
        onStreamProgress: async progress => {
          try { await designTaskRepository.addEvent(taskId, 'task.model-stream', { taskId, progress }); }
          catch { throw new ProviderError(503, 'MODEL_PROGRESS_STORAGE_FAILED', '任务进度保存失败，结果未提交。'); }
        },
        onProgress: message => {
          progressWrites = progressWrites.then(async () => {
            await designTaskRepository.addEvent(taskId, 'task.progress', { taskId, message });
          });
        },
      });
      await progressWrites;
      await this.assertNotCancelled(taskId, controller.signal);

      task = await this.transition(taskId, 'VALIDATING');
      const validated = changeValidator.validate(candidate, context);
      await this.assertNotCancelled(taskId, controller.signal);
      task = await this.transition(taskId, 'COMMITTING');
      const result = await this.revisions.commit(task.projectId, {
        baseRevisionId: task.baseRevisionId,
        source: 'AI',
        summary: validated.summary,
        createCheckpoint: true,
        operations: validated.operations,
      }, task.id);

      const finishedAt = new Date();
      task = await designTaskRepository.update(taskId, {
        status: 'SUCCEEDED',
        resultRevisionId: result.revisionId,
        errorCode: null,
        summary: validated.summary,
        finishedAt,
      });
      await designTaskRepository.addMessage(task.conversationId, 'assistant', validated.summary, task.id);
      await designTaskRepository.addEvent(taskId, 'task.completed', {
        taskId,
        status: 'SUCCEEDED',
        resultRevisionId: result.revisionId,
        changedFiles: result.changedFiles,
        summary: validated.summary,
      });
    } catch (error) {
      task = (await designTaskRepository.get(taskId)) ?? task;
      if (controller.signal.aborted || task.cancelRequestedAt || (error instanceof Error && error.name === 'AbortError')) {
        await this.finishCancelled(task);
      } else {
        await this.finishFailure(task, error);
      }
    }
  }
}

export const designTaskExecutor = new DesignTaskExecutor();

export function createDesignTaskService(executor: DesignTaskExecutor = designTaskExecutor) {
  return {
    modelStatus() {
      return providerRegistry.status();
    },

    async create(projectId: string, request: CreateDesignTaskInput, rawIdempotencyKey?: string): Promise<CreateDesignTaskResponse> {
      const idempotencyKey = rawIdempotencyKey === undefined
        ? undefined
        : idempotencyKeySchema.parse(rawIdempotencyKey);
      if (idempotencyKey) {
        const existing = await designTaskRepository.findByIdempotencyKey(projectId, idempotencyKey);
        if (existing) {
          return {
            taskId: existing.id,
            conversationId: existing.conversationId,
            status: existing.status,
            eventsUrl: `/api/v1/design-tasks/${existing.id}/events`,
          };
        }
      }

      const project = await projectRepository.requireProject(projectId);
      if (project.currentRevisionId !== request.baseRevisionId) {
        throw new AppError(409, 'REVISION_CONFLICT', '项目已被其他操作更新，请基于最新版本重新提交。');
      }
      let normalizedRequest = request;
      if (request.scope.type === 'PAGE') {
        const targetPath = normalizeProjectPath(request.scope.targetPath);
        if (!targetPath.toLowerCase().endsWith('.html')) {
          throw new AppError(422, 'CHANGE_REJECTED', '页面范围任务必须选择 HTML 文件。');
        }
        const files = await projectRepository.currentFiles(projectId);
        if (!files.some(file => file.path === targetPath)) {
          throw new AppError(404, 'FILE_NOT_FOUND', '目标页面不存在。');
        }
        normalizedRequest = { ...request, scope: { type: 'PAGE', targetPath } };
      }
      const active = await designTaskRepository.findActive(projectId);
      if (active) throw new AppError(409, 'TASK_ALREADY_RUNNING', '该项目已有设计任务正在执行。');
      const configId = request.modelConfigId === undefined ? project.modelConfigId : request.modelConfigId;
      const selection = configId ? await modelSettingsService.resolve(configId) : undefined;
      // Capture the adapter now so later settings edits cannot reroute an in-flight task.
      const adapter = selection?.adapter ?? providerRegistry.getSelected();
      if (!adapter.configured) throw new AppError(503, 'MODEL_PROVIDER_UNAVAILABLE', '请先配置服务商 APIKey。');
      const task = await designTaskRepository.create({
        projectId,
        request: normalizedRequest,
        providerType: adapter.providerType,
        modelId: adapter.modelId,
        modelConfigId: selection?.modelConfigId ?? null,
        providerName: selection?.providerName,
        providerHost: selection?.providerHost ?? (adapter.providerType === 'openai' ? env.MODEL_BASE_URL : undefined),
        providerId: selection?.providerId,
        modelCatalogId: selection?.modelCatalogId,
        modelName: selection?.modelName,
        idempotencyKey,
      });
      executor.schedule(task.id, adapter);
      return {
        taskId: task.id,
        conversationId: task.conversationId,
        status: task.status,
        eventsUrl: `/api/v1/design-tasks/${task.id}/events`,
      };
    },

    async get(taskId: string) {
      const task = await designTaskRepository.get(taskId);
      if (!task) throw new AppError(404, 'TASK_NOT_FOUND', '设计任务不存在。');
      const events = await designTaskRepository.recentStreamEvents(taskId);
      return { ...serializeTask(task), streamEvents: events.reverse().flatMap(event => {
        const result = modelStreamProgressSchema.safeParse(event.payloadJson.progress);
        return result.success ? [result.data] : [];
      }) };
    },

    async cancel(taskId: string) {
      const current = await designTaskRepository.get(taskId);
      if (!current) throw new AppError(404, 'TASK_NOT_FOUND', '设计任务不存在。');
      if (designTaskRepository.isTerminal(current.status)) return serializeTask(current);
      if (current.status === 'COMMITTING') {
        throw new AppError(409, 'TASK_CANNOT_CANCEL', '任务正在原子提交，当前不能取消。');
      }
      const task = await designTaskRepository.requestCancel(taskId);
      executor.cancel(taskId);
      return serializeTask(task);
    },

    async messages(projectId: string) {
      await projectRepository.requireProject(projectId);
      const { conversation, items, tasks } = await designTaskRepository.messages(projectId);
      const scopes = new Map<string, ConversationMessage['taskScope']>(tasks.map(task => [task.id,
        task.scope === 'PROJECT' ? { type: 'PROJECT' }
          : task.scope === 'PAGE' && task.targetPath ? { type: 'PAGE', targetPath: task.targetPath } : null,
      ]));
      return {
        conversationId: conversation?.id ?? null,
        items: items.map(message => ({
          id: message.id,
          conversationId: message.conversationId,
          role: message.role,
          content: message.content,
          taskId: message.taskId,
          taskScope: message.taskId ? scopes.get(message.taskId) ?? null : null,
          createdAt: message.createdAt.toISOString(),
        })),
      };
    },

    eventsAfter(taskId: string, afterId: number) {
      return designTaskRepository.eventsAfter(taskId, afterId);
    },

    isActive(status: DesignTaskStatus) {
      return activeStatuses.includes(status);
    },
  };
}

export const designTaskService = createDesignTaskService();
export type DesignTaskService = ReturnType<typeof createDesignTaskService>;
