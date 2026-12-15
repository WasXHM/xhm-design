import { randomUUID } from 'node:crypto';
import type { RevisionSource, ViewportOrder } from '@xhm-design/contracts';
import type { Transaction } from 'sequelize';
import { database } from '../config/database.js';
import { AppError } from '../errors/AppError.js';
import {
  ConversationModel,
  DesignTaskModel,
  MessageModel,
  PreviewSessionModel,
  ProjectFileModel,
  ProjectModel,
  ProjectRevisionModel,
  RevisionFileModel,
  TaskEventModel,
} from '../models/index.js';

export type ManifestEntry = {
  path: string;
  blobHash: string;
  byteSize: number;
  mimeType: string;
  lastRevisionId: string;
};

type InitialFile = Omit<ManifestEntry, 'lastRevisionId'>;

async function requireProject(projectId: string, transaction?: Transaction) {
  const project = await ProjectModel.findByPk(projectId, { transaction });
  if (!project || !project.currentRevisionId) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', '项目不存在。');
  }
  return project;
}

async function countPages(projectId: string) {
  const files = await ProjectFileModel.findAll({ where: { projectId }, attributes: ['path'] });
  return files.filter(file => file.path.toLowerCase().endsWith('.html')).length;
}

export const projectRepository = {
  requireProject,

  async list() {
    const rows = await ProjectModel.findAll({ order: [['updatedAt', 'DESC']] });
    return Promise.all(rows.filter(row => row.currentRevisionId).map(async row => ({
      model: row,
      pageCount: await countPages(row.id),
    })));
  },

  async pageCount(projectId: string) {
    return countPages(projectId);
  },

  async currentFiles(projectId: string): Promise<ManifestEntry[]> {
    const rows = await ProjectFileModel.findAll({ where: { projectId }, order: [['path', 'ASC']] });
    return rows.map(row => ({
      path: row.path,
      blobHash: row.blobHash,
      byteSize: Number(row.byteSize),
      mimeType: row.mimeType,
      lastRevisionId: row.lastRevisionId,
    }));
  },

  async revisionFiles(projectId: string, revisionId: string): Promise<ManifestEntry[]> {
    const revision = await ProjectRevisionModel.findOne({ where: { id: revisionId, projectId } });
    if (!revision) throw new AppError(404, 'REVISION_NOT_FOUND', '指定版本不存在。');
    const rows = await RevisionFileModel.findAll({ where: { revisionId }, order: [['path', 'ASC']] });
    return rows.map(row => ({
      path: row.path,
      blobHash: row.blobHash,
      byteSize: Number(row.byteSize),
      mimeType: row.mimeType,
      lastRevisionId: revisionId,
    }));
  },

  async createInitial(name: string, files: InitialFile[], summary = '创建项目') {
    const projectId = randomUUID();
    const revisionId = randomUUID();
    await database.transaction(async transaction => {
      await ProjectModel.create({
        id: projectId,
        name,
        currentRevisionId: revisionId,
        revisionNumber: 1,
      }, { transaction });
      await ProjectRevisionModel.create({
        id: revisionId,
        projectId,
        number: 1,
        parentRevisionId: null,
        source: 'INIT',
        isCheckpoint: true,
        taskId: null,
        summary,
      }, { transaction });
      await RevisionFileModel.bulkCreate(files.map(file => ({ ...file, revisionId })), { transaction });
      await ProjectFileModel.bulkCreate(files.map(file => ({
        id: randomUUID(),
        projectId,
        ...file,
        lastRevisionId: revisionId,
      })), { transaction });
    });
    return requireProject(projectId);
  },

  async rename(projectId: string, name: string) {
    const project = await requireProject(projectId);
    project.name = name;
    await project.save();
    return project;
  },

  async saveLayout(projectId: string, viewportOrder: ViewportOrder) {
    const project = await requireProject(projectId);
    project.viewportOrder = viewportOrder;
    await project.save({ fields: ['viewportOrder', 'updatedAt'] });
    return project;
  },

  async remove(projectId: string) {
    await requireProject(projectId);
    await database.transaction(async transaction => {
      const revisions = await ProjectRevisionModel.findAll({ where: { projectId }, attributes: ['id'], transaction });
      const revisionIds = revisions.map(revision => revision.id);
      const tasks = await DesignTaskModel.findAll({ where: { projectId }, attributes: ['id'], transaction });
      const taskIds = tasks.map(task => task.id);
      const conversations = await ConversationModel.findAll({ where: { projectId }, attributes: ['id'], transaction });
      const conversationIds = conversations.map(conversation => conversation.id);
      if (revisionIds.length > 0) await RevisionFileModel.destroy({ where: { revisionId: revisionIds }, transaction });
      if (taskIds.length > 0) await TaskEventModel.destroy({ where: { taskId: taskIds }, transaction });
      if (conversationIds.length > 0) await MessageModel.destroy({ where: { conversationId: conversationIds }, transaction });
      await DesignTaskModel.destroy({ where: { projectId }, transaction });
      await ConversationModel.destroy({ where: { projectId }, transaction });
      await PreviewSessionModel.destroy({ where: { projectId }, transaction });
      await ProjectFileModel.destroy({ where: { projectId }, transaction });
      await ProjectRevisionModel.destroy({ where: { projectId }, transaction });
      await ProjectModel.destroy({ where: { id: projectId }, transaction });
    });
  },

  async commit(input: {
    projectId: string;
    baseRevisionId: string;
    source: RevisionSource;
    taskId?: string;
    summary: string;
    isCheckpoint: boolean;
    checkpointBase?: boolean;
    manifest: ManifestEntry[];
    changedFiles: Set<string>;
  }) {
    const revisionId = randomUUID();
    let revisionNumber = 0;
    await database.transaction(async transaction => {
      const project = await requireProject(input.projectId, transaction);
      if (project.currentRevisionId !== input.baseRevisionId) {
        throw new AppError(409, 'REVISION_CONFLICT', '项目已被其他操作更新，请检查最新版本后重试。', {
          expectedRevisionId: input.baseRevisionId,
          currentRevisionId: project.currentRevisionId,
        });
      }
      revisionNumber = Number(project.revisionNumber) + 1;
      const [affectedRows] = await ProjectModel.update(
        { currentRevisionId: revisionId, revisionNumber },
        { where: { id: input.projectId, currentRevisionId: input.baseRevisionId }, transaction },
      );
      if (affectedRows !== 1) {
        throw new AppError(409, 'REVISION_CONFLICT', '项目已被其他操作更新，请检查最新版本后重试。');
      }

      if (input.checkpointBase) {
        await ProjectRevisionModel.update({ isCheckpoint: true }, {
          where: { id: input.baseRevisionId, projectId: input.projectId }, transaction,
        });
      }

      await ProjectRevisionModel.create({
        id: revisionId,
        projectId: input.projectId,
        number: revisionNumber,
        parentRevisionId: input.baseRevisionId,
        source: input.source,
        isCheckpoint: input.isCheckpoint,
        taskId: input.taskId ?? null,
        summary: input.summary,
      }, { transaction });
      await RevisionFileModel.bulkCreate(input.manifest.map(file => ({
        revisionId,
        path: file.path,
        blobHash: file.blobHash,
        byteSize: file.byteSize,
        mimeType: file.mimeType,
      })), { transaction });
      await ProjectFileModel.destroy({ where: { projectId: input.projectId }, transaction });
      await ProjectFileModel.bulkCreate(input.manifest.map(file => ({
        id: randomUUID(),
        projectId: input.projectId,
        path: file.path,
        blobHash: file.blobHash,
        byteSize: file.byteSize,
        mimeType: file.mimeType,
        lastRevisionId: input.changedFiles.has(file.path) ? revisionId : file.lastRevisionId,
      })), { transaction });
    });
    return { revisionId, revisionNumber };
  },

  async revisions(projectId: string) {
    await requireProject(projectId);
    return ProjectRevisionModel.findAll({
      where: { projectId, isCheckpoint: true },
      order: [['number', 'DESC']],
    });
  },
};
