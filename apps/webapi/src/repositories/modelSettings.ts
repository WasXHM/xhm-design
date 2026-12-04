import type { SaveAiModelInput, SaveModelConfigInput } from '@xhm-design/contracts';
import { AiModelModel, AiProviderModel, ModelConfigModel } from '../models/index.js';
import { AppError } from '../errors/AppError.js';
import { projectRepository } from './projects.js';

export const modelSettingsRepository = {
  async list() {
    const [providers, models, configs] = await Promise.all([
      AiProviderModel.findAll({ order: [['createdAt', 'ASC']] }),
      AiModelModel.findAll({ order: [['createdAt', 'ASC']] }),
      ModelConfigModel.findAll({ order: [['createdAt', 'ASC']] }),
    ]);
    return { providers, models, configs };
  },
  async requireProvider(id: string) {
    const item = await AiProviderModel.findByPk(id);
    if (!item) throw new AppError(404, 'PROVIDER_NOT_FOUND', '服务商不存在。');
    return item;
  },
  createProvider(input: { name: string; host: string; apiKeyEncrypted: string }) {
    return AiProviderModel.create(input);
  },
  async updateProvider(id: string, input: { name: string; host: string; apiKeyEncrypted?: string }) {
    return (await this.requireProvider(id)).update(input);
  },
  async removeProvider(id: string) {
    const item = await this.requireProvider(id);
    if (await ModelConfigModel.count({ where: { providerId: id } })) {
      throw new AppError(409, 'RESOURCE_REFERENCED', '请先删除引用该服务商的模型组合。');
    }
    await item.destroy();
  },
  async requireModel(id: string) {
    const item = await AiModelModel.findByPk(id);
    if (!item) throw new AppError(404, 'MODEL_NOT_FOUND', '模型枚举不存在。');
    return item;
  },
  createModel(input: SaveAiModelInput) {
    return AiModelModel.create(input);
  },
  async updateModel(id: string, input: SaveAiModelInput) {
    return (await this.requireModel(id)).update(input);
  },
  async removeModel(id: string) {
    const item = await this.requireModel(id);
    if (await ModelConfigModel.count({ where: { modelCatalogId: id } })) {
      throw new AppError(409, 'RESOURCE_REFERENCED', '请先删除引用该模型的模型组合。');
    }
    await item.destroy();
  },
  async requireConfig(id: string) {
    const item = await ModelConfigModel.findByPk(id);
    if (!item) throw new AppError(404, 'MODEL_CONFIG_NOT_FOUND', '模型组合不存在，请重新选择。');
    return item;
  },
  createConfig(input: SaveModelConfigInput) {
    return ModelConfigModel.create(input);
  },
  async updateConfig(id: string, input: SaveModelConfigInput) {
    return (await this.requireConfig(id)).update(input);
  },
  async removeConfig(id: string) {
    await (await this.requireConfig(id)).destroy();
  },
  async getSelection(projectId: string) {
    return { modelConfigId: (await projectRepository.requireProject(projectId)).modelConfigId };
  },
  async saveSelection(projectId: string, modelConfigId: string | null) {
    const project = await projectRepository.requireProject(projectId);
    if (modelConfigId) await this.requireConfig(modelConfigId);
    await project.update({ modelConfigId });
    return { modelConfigId };
  },
};
