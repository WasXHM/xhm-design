import type { AiModel, AiProvider, CreateAiProviderInput, ModelConfig, ModelSettings, SaveAiModelInput, SaveModelConfigInput, UpdateAiProviderInput } from '@xhm-design/contracts';
import { UniqueConstraintError } from 'sequelize';
import { env } from '../config/env.js';
import { AppError } from '../errors/AppError.js';
import { OpenAIProvider } from '../providers/OpenAIProvider.js';
import { modelSettingsRepository } from '../repositories/modelSettings.js';
import { modelSecrets, type ModelSecrets } from './modelSecrets.js';

function publicProvider(item: { id: string; name: string; host: string; apiKeyEncrypted: string }): AiProvider {
  return { id: item.id, name: item.name, host: item.host, hasApiKey: Boolean(item.apiKeyEncrypted) };
}
function publicModel(item: AiModel): AiModel {
  return { id: item.id, name: item.name, modelId: item.modelId };
}
function publicConfig(item: ModelConfig): ModelConfig {
  return { id: item.id, name: item.name, providerId: item.providerId, modelCatalogId: item.modelCatalogId };
}
async function unique<T>(message: string, operation: () => Promise<T>) {
  try { return await operation(); } catch (error) {
    if (error instanceof UniqueConstraintError) throw new AppError(409, 'RESOURCE_CONFLICT', message);
    throw error;
  }
}

export function createModelSettingsService(repository = modelSettingsRepository, secrets: ModelSecrets = modelSecrets) {
  return {
    async list(): Promise<ModelSettings> {
      const items = await repository.list();
      return { providers: items.providers.map(publicProvider), models: items.models.map(publicModel), configs: items.configs.map(publicConfig) };
    },
    async createProvider(input: CreateAiProviderInput) {
      const apiKeyEncrypted = await secrets.encrypt(input.apiKey, input.host);
      return unique('该 Host 已绑定服务商，请编辑现有服务商的 APIKey。', async () => publicProvider(await repository.createProvider({
        name: input.name, host: input.host, apiKeyEncrypted,
      })));
    },
    async updateProvider(id: string, input: UpdateAiProviderInput) {
      const current = await repository.requireProvider(id);
      if (input.host !== current.host && !input.apiKey) {
        throw new AppError(400, 'API_KEY_REQUIRED', '修改 Host 时，请同时填写与新 Host 对应的 APIKey。');
      }
      const apiKeyEncrypted = input.apiKey ? await secrets.encrypt(input.apiKey, input.host) : undefined;
      return unique('该 Host 已绑定其他服务商。', async () => publicProvider(await repository.updateProvider(id, {
        name: input.name, host: input.host, ...(apiKeyEncrypted ? { apiKeyEncrypted } : {}),
      })));
    },
    removeProvider: (id: string) => repository.removeProvider(id),
    createModel: (input: SaveAiModelInput) => unique('该模型标识已存在。', async () => publicModel(await repository.createModel(input))),
    updateModel: (id: string, input: SaveAiModelInput) => unique('该模型标识已存在。', async () => publicModel(await repository.updateModel(id, input))),
    removeModel: (id: string) => repository.removeModel(id),
    async saveConfig(id: string | undefined, input: SaveModelConfigInput) {
      await Promise.all([repository.requireProvider(input.providerId), repository.requireModel(input.modelCatalogId)]);
      return unique('该服务商与模型的组合已存在。', async () => publicConfig(await (id ? repository.updateConfig(id, input) : repository.createConfig(input))));
    },
    removeConfig: (id: string) => repository.removeConfig(id),
    getSelection: (projectId: string) => repository.getSelection(projectId),
    saveSelection: (projectId: string, modelConfigId: string | null) => repository.saveSelection(projectId, modelConfigId),
    async resolve(id: string) {
      const config = await repository.requireConfig(id);
      const [provider, model] = await Promise.all([
        repository.requireProvider(config.providerId), repository.requireModel(config.modelCatalogId),
      ]);
      const apiKey = await secrets.decrypt(provider.apiKeyEncrypted, provider.host);
      return {
        adapter: new OpenAIProvider(model.modelId, apiKey, provider.host, env.MODEL_REQUEST_TIMEOUT_MS, env.MODEL_MAX_OUTPUT_TOKENS, undefined, env.MODEL_MAX_RESPONSE_BYTES, { connectMs: env.MODEL_CONNECT_TIMEOUT_MS, headersMs: env.MODEL_HEADERS_TIMEOUT_MS, idleMs: env.MODEL_STREAM_IDLE_TIMEOUT_MS }),
        modelConfigId: config.id,
        providerName: provider.name,
        providerHost: provider.host,
        providerId: provider.id,
        modelCatalogId: model.id,
        modelName: model.name,
      };
    },
  };
}

export const modelSettingsService = createModelSettingsService();
