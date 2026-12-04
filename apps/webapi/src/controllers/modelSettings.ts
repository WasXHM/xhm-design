import { createAiProviderSchema, projectModelSelectionSchema, saveAiModelSchema, saveModelConfigSchema, updateAiProviderSchema } from '@xhm-design/contracts';
import type { Context } from 'koa';
import { z } from 'zod';
import { modelSettingsService } from '../services/modelSettings.js';

const id = z.string().uuid();
export function createModelSettingsController(service = modelSettingsService) {
  return {
    async list(ctx: Context) { ctx.set('Cache-Control', 'no-store'); ctx.body = await service.list(); },
    async createProvider(ctx: Context) { ctx.body = await service.createProvider(createAiProviderSchema.parse(ctx.request.body)); ctx.status = 201; },
    async updateProvider(ctx: Context) { ctx.body = await service.updateProvider(id.parse(ctx.params.id), updateAiProviderSchema.parse(ctx.request.body)); },
    async removeProvider(ctx: Context) { await service.removeProvider(id.parse(ctx.params.id)); ctx.status = 204; },
    async createModel(ctx: Context) { ctx.body = await service.createModel(saveAiModelSchema.parse(ctx.request.body)); ctx.status = 201; },
    async updateModel(ctx: Context) { ctx.body = await service.updateModel(id.parse(ctx.params.id), saveAiModelSchema.parse(ctx.request.body)); },
    async removeModel(ctx: Context) { await service.removeModel(id.parse(ctx.params.id)); ctx.status = 204; },
    async createConfig(ctx: Context) { ctx.body = await service.saveConfig(undefined, saveModelConfigSchema.parse(ctx.request.body)); ctx.status = 201; },
    async updateConfig(ctx: Context) { ctx.body = await service.saveConfig(id.parse(ctx.params.id), saveModelConfigSchema.parse(ctx.request.body)); },
    async removeConfig(ctx: Context) { await service.removeConfig(id.parse(ctx.params.id)); ctx.status = 204; },
    async getSelection(ctx: Context) { ctx.body = await service.getSelection(id.parse(ctx.params.projectId)); },
    async saveSelection(ctx: Context) {
      ctx.body = await service.saveSelection(id.parse(ctx.params.projectId), projectModelSelectionSchema.parse(ctx.request.body).modelConfigId);
    },
  };
}
