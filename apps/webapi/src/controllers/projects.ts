import type { Context } from 'koa';
import { createProjectSchema, importProjectSchema, projectLayoutSchema, renameProjectSchema } from '@xhm-design/contracts';
import { z } from 'zod';
import { projectService, type ProjectService } from '../services/projects.js';

const idSchema = z.string().uuid();

export function createProjectController(service: ProjectService = projectService) {
  return {
    async list(ctx: Context) {
      ctx.body = await service.list();
    },

    async get(ctx: Context) {
      ctx.body = await service.get(idSchema.parse(ctx.params.projectId));
    },

    async listFiles(ctx: Context) {
      const project = await service.get(idSchema.parse(ctx.params.projectId));
      ctx.body = { revisionId: project.currentRevisionId, items: project.files };
    },

    async create(ctx: Context) {
      ctx.status = 201;
      ctx.body = await service.create(createProjectSchema.parse(ctx.request.body));
    },

    async importFolder(ctx: Context) {
      ctx.status = 201;
      ctx.body = await service.importFolder(importProjectSchema.parse(ctx.request.body));
    },

    async rename(ctx: Context) {
      ctx.body = await service.rename(idSchema.parse(ctx.params.projectId), renameProjectSchema.parse(ctx.request.body));
    },

    async saveLayout(ctx: Context) {
      ctx.body = await service.saveLayout(idSchema.parse(ctx.params.projectId), projectLayoutSchema.parse(ctx.request.body));
    },

    async remove(ctx: Context) {
      await service.remove(idSchema.parse(ctx.params.projectId));
      ctx.status = 204;
    },
  };
}
