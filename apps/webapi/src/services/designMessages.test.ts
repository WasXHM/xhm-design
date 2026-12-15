import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { conversationMessagesSchema, type MessageRole } from '@xhm-design/contracts';
import { Op } from 'sequelize';
import { ConversationModel, DesignTaskModel, MessageModel, ProjectModel } from '../models/index.js';
import { projectRepository } from '../repositories/projects.js';
import { createDesignTaskService } from './designTasks.js';

afterEach(() => vi.restoreAllMocks());

function setup() {
  const projectId = randomUUID();
  const conversationId = randomUUID();
  vi.spyOn(projectRepository, 'requireProject').mockResolvedValue(ProjectModel.build({ id: projectId, name: '范围标记测试' }));
  const conversation = vi.spyOn(ConversationModel, 'findOne').mockResolvedValue(ConversationModel.build({ id: conversationId, projectId }));
  const messages = vi.spyOn(MessageModel, 'findAll').mockResolvedValue([]);
  const tasks = vi.spyOn(DesignTaskModel, 'findAll').mockResolvedValue([]);
  function message(taskId: string | null, role: MessageRole = 'user') {
    return MessageModel.build({ id: randomUUID(), conversationId, taskId, role, content: '历史内容', createdAt: new Date('2026-12-13T10:00:00Z') });
  }
  function task(id: string, scope: 'PAGE' | 'PROJECT', targetPath: string | null) {
    return DesignTaskModel.build({ id, projectId, conversationId, userMessageId: randomUUID(), scope, targetPath, baseRevisionId: randomUUID(), status: 'SUCCEEDED', providerType: 'mock', modelId: 'test' });
  }
  return { projectId, conversationId, conversation, messages, tasks, message, task, service: createDesignTaskService() };
}

describe('conversation message scope snapshots', () => {
  it('keeps each task’s original scope across multiple targets and all message roles', async () => {
    const { projectId, conversationId, messages, tasks, message, task, service } = setup();
    const first = randomUUID(), second = randomUUID(), third = randomUUID();
    messages.mockResolvedValue([
      message(first), message(first, 'assistant'), message(second), message(second, 'system-event'), message(third),
    ]);
    // Task order must not affect the message-to-scope mapping. Paths remain useful even after files are removed.
    tasks.mockResolvedValue([task(third, 'PAGE', 'pages/help/index.html'), task(second, 'PROJECT', null), task(first, 'PAGE', 'pages/shop/index.html')]);
    const result = conversationMessagesSchema.parse(await service.messages(projectId));
    expect(result.items.map(item => item.taskScope)).toEqual([
      { type: 'PAGE', targetPath: 'pages/shop/index.html' }, { type: 'PAGE', targetPath: 'pages/shop/index.html' },
      { type: 'PROJECT' }, { type: 'PROJECT' }, { type: 'PAGE', targetPath: 'pages/help/index.html' },
    ]);
    expect(tasks).toHaveBeenCalledTimes(1);
    expect(tasks).toHaveBeenCalledWith({
      attributes: ['id', 'scope', 'targetPath'],
      where: { id: { [Op.in]: [first, second, third] }, projectId, conversationId },
    });
  });

  it('reports unknown scope for unlinked, missing or incomplete historical tasks', async () => {
    const { projectId, messages, tasks, message, task, service } = setup();
    const missing = randomUUID(), incomplete = randomUUID();
    messages.mockResolvedValue([message(null), message(missing), message(incomplete)]);
    tasks.mockResolvedValue([task(incomplete, 'PAGE', null)]);
    expect((await service.messages(projectId)).items.map(item => item.taskScope)).toEqual([null, null, null]);
  });

  it('does not query task scopes when no conversation or linked tasks exist', async () => {
    const { projectId, conversation, messages, tasks, message, service } = setup();
    messages.mockResolvedValue([message(null, 'system-event')]);
    expect((await service.messages(projectId)).items[0]?.taskScope).toBeNull();
    conversation.mockResolvedValue(null);
    expect(await service.messages(projectId)).toEqual({ conversationId: null, items: [] });
    expect(tasks).not.toHaveBeenCalled();
  });
});
