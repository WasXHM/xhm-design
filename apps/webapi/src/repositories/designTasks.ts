import { randomUUID } from 'node:crypto';
import type { CreateDesignTaskInput, DesignTaskStatus, MessageRole } from '@xhm-design/contracts';
import { Op } from 'sequelize';
import { database } from '../config/database.js';
import { AppError } from '../errors/AppError.js';
import { ConversationModel, DesignTaskModel, MessageModel, ProjectModel, TaskEventModel } from '../models/index.js';

const terminalStatuses: DesignTaskStatus[] = ['SUCCEEDED', 'FAILED', 'CANCELLED', 'CONFLICT'];
const activeStatuses: DesignTaskStatus[] = ['QUEUED', 'RUNNING', 'VALIDATING', 'COMMITTING'];

export const designTaskRepository = {
  async create(input: {
    projectId: string;
    request: CreateDesignTaskInput;
    providerType: string;
    modelId: string;
    modelConfigId?: string | null;
    providerName?: string;
    providerHost?: string;
    providerId?: string;
    modelCatalogId?: string;
    modelName?: string;
    idempotencyKey?: string;
  }) {
    if (input.idempotencyKey) {
      const existing = await DesignTaskModel.findOne({
        where: { projectId: input.projectId, idempotencyKey: input.idempotencyKey },
      });
      if (existing) return existing;
    }

    return database.transaction(async transaction => {
      if (input.modelConfigId !== undefined) {
        await ProjectModel.update({ modelConfigId: input.modelConfigId }, { where: { id: input.projectId }, transaction });
      }
      let conversation = input.request.conversationId
        ? await ConversationModel.findOne({
          where: { id: input.request.conversationId, projectId: input.projectId },
          transaction,
        })
        : await ConversationModel.findOne({
          where: { projectId: input.projectId },
          order: [['createdAt', 'DESC']],
          transaction,
        });
      if (input.request.conversationId && !conversation) {
        throw new AppError(404, 'CONVERSATION_NOT_FOUND', '对话不存在。');
      }
      conversation ??= await ConversationModel.create({ projectId: input.projectId }, { transaction });

      const taskId = randomUUID();
      const userMessage = await MessageModel.create({
        id: randomUUID(),
        conversationId: conversation.id,
        role: 'user',
        content: input.request.instruction,
        taskId,
      }, { transaction });
      const task = await DesignTaskModel.create({
        id: taskId,
        projectId: input.projectId,
        conversationId: conversation.id,
        userMessageId: userMessage.id,
        scope: input.request.scope.type,
        targetPath: input.request.scope.type === 'PAGE' ? input.request.scope.targetPath : null,
        baseRevisionId: input.request.baseRevisionId,
        resultRevisionId: null,
        status: 'QUEUED',
        providerType: input.providerType,
        modelId: input.modelId,
        modelConfigId: input.modelConfigId ?? null,
        providerName: input.providerName ?? null,
        providerHost: input.providerHost ?? null,
        providerId: input.providerId ?? null,
        modelCatalogId: input.modelCatalogId ?? null,
        modelName: input.modelName ?? null,
        errorCode: null,
        summary: null,
        cancelRequestedAt: null,
        startedAt: null,
        finishedAt: null,
        idempotencyKey: input.idempotencyKey ?? null,
      }, { transaction });
      await TaskEventModel.create({
        taskId,
        eventType: 'task.status',
        payloadJson: { taskId, status: 'QUEUED' },
      }, { transaction });
      return task;
    });
  },

  get(taskId: string) {
    return DesignTaskModel.findByPk(taskId);
  },

  findByIdempotencyKey(projectId: string, idempotencyKey: string) {
    return DesignTaskModel.findOne({ where: { projectId, idempotencyKey } });
  },

  findActive(projectId: string) {
    return DesignTaskModel.findOne({
      where: { projectId, status: { [Op.in]: activeStatuses } },
      order: [['createdAt', 'DESC']],
    });
  },

  async update(taskId: string, values: Partial<{
    status: DesignTaskStatus;
    resultRevisionId: string | null;
    errorCode: string | null;
    summary: string | null;
    cancelRequestedAt: Date | null;
    startedAt: Date | null;
    finishedAt: Date | null;
  }>) {
    const task = await DesignTaskModel.findByPk(taskId);
    if (!task) throw new AppError(404, 'TASK_NOT_FOUND', '设计任务不存在。');
    await task.update(values);
    return task;
  },

  addEvent(taskId: string, eventType: string, payload: Record<string, unknown>) {
    return TaskEventModel.create({ taskId, eventType, payloadJson: payload });
  },

  async requestCancel(taskId: string) {
    const task = await DesignTaskModel.findByPk(taskId);
    if (!task) throw new AppError(404, 'TASK_NOT_FOUND', '设计任务不存在。');
    if (terminalStatuses.includes(task.status)) return task;
    task.cancelRequestedAt = new Date();
    await task.save();
    return task;
  },

  async addMessage(conversationId: string, role: MessageRole, content: string, taskId: string | null) {
    return MessageModel.create({ conversationId, role, content, taskId });
  },

  async messages(projectId: string) {
    const conversation = await ConversationModel.findOne({
      where: { projectId },
      order: [['createdAt', 'DESC']],
    });
    if (!conversation) return { conversation: null, items: [], tasks: [] };
    const items = await MessageModel.findAll({
      where: { conversationId: conversation.id },
      order: [['createdAt', 'ASC']],
    });
    const taskIds = [...new Set(items.flatMap(message => message.taskId ? [message.taskId] : []))];
    const tasks = taskIds.length ? await DesignTaskModel.findAll({
      attributes: ['id', 'scope', 'targetPath'],
      where: { id: { [Op.in]: taskIds }, projectId, conversationId: conversation.id },
    }) : [];
    return { conversation, items, tasks };
  },

  async messagesForConversation(conversationId: string) {
    return MessageModel.findAll({
      where: { conversationId },
      order: [['createdAt', 'ASC']],
    });
  },

  listActive() {
    return DesignTaskModel.findAll({
      where: { status: { [Op.in]: activeStatuses } },
      order: [['createdAt', 'ASC']],
    });
  },

  recentStreamEvents(taskId: string) {
    return TaskEventModel.findAll({ where: { taskId, eventType: 'task.model-stream' }, order: [['id', 'DESC']], limit: 40 });
  },

  eventsAfter(taskId: string, afterId: number) {
    return TaskEventModel.findAll({
      where: { taskId, id: { [Op.gt]: afterId } },
      order: [['id', 'ASC']],
      limit: 100,
    });
  },

  isTerminal(status: DesignTaskStatus) {
    return terminalStatuses.includes(status);
  },
};
