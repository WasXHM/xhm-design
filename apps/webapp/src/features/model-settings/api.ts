import {
  aiModelSchema, aiProviderSchema, modelConfigSchema, modelSettingsSchema, projectModelSelectionSchema,
  type CreateAiProviderInput, type UpdateAiProviderInput, type SaveAiModelInput, type SaveModelConfigInput,
} from '@xhm-design/contracts';
import { requestEmpty, requestJson } from '../../lib/api.js';

const root = '/model-settings';
export const modelSettingsQueryKey = ['model-settings'] as const;
export const getModelSettings = (signal?: AbortSignal) => requestJson(root, modelSettingsSchema, { signal });
export const createAiProvider = (input: CreateAiProviderInput) => requestJson(`${root}/providers`, aiProviderSchema, { method: 'POST', body: JSON.stringify(input) });
export const updateAiProvider = (id: string, input: UpdateAiProviderInput) => requestJson(`${root}/providers/${id}`, aiProviderSchema, { method: 'PUT', body: JSON.stringify(input) });
export const saveAiModel = (id: string | undefined, input: SaveAiModelInput) => requestJson(`${root}/models${id ? `/${id}` : ''}`, aiModelSchema, { method: id ? 'PUT' : 'POST', body: JSON.stringify(input) });
export const saveModelConfig = (id: string | undefined, input: SaveModelConfigInput) => requestJson(`${root}/configs${id ? `/${id}` : ''}`, modelConfigSchema, { method: id ? 'PUT' : 'POST', body: JSON.stringify(input) });
export const removeModelSetting = (kind: 'providers' | 'models' | 'configs', id: string) => requestEmpty(`${root}/${kind}/${id}`, { method: 'DELETE' });
export const getProjectModelSelection = (projectId: string, signal?: AbortSignal) => requestJson(`/projects/${projectId}/model-selection`, projectModelSelectionSchema, { signal });
export const saveProjectModelSelection = (projectId: string, modelConfigId: string | null) => requestJson(`/projects/${projectId}/model-selection`, projectModelSelectionSchema, { method: 'PUT', body: JSON.stringify({ modelConfigId }) });
