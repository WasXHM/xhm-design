import { z } from 'zod';

export const providerHostSchema = z.string().trim().min(1, '请输入服务商 Host').max(500)
  .url('请输入完整的 HTTP 或 HTTPS 地址')
  .refine(value => {
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
    } catch { return false; }
  }, 'Host 仅支持 HTTP / HTTPS，不能包含账号、密码、查询参数或片段')
  .transform(value => new URL(value).href.replace(/\/+$/, ''));

const nameSchema = z.string().trim().min(1, '请输入名称').max(120, '名称不能超过 120 个字符');
const apiKeySchema = z.string().trim().min(1, '请输入 APIKey').max(4096)
  .regex(/^[\x21-\x7e]+$/, 'APIKey 不能包含空格、换行或非 ASCII 字符');

export const createAiProviderSchema = z.object({
  name: nameSchema,
  host: providerHostSchema,
  apiKey: apiKeySchema,
}).strict();
export const updateAiProviderSchema = createAiProviderSchema.extend({ apiKey: apiKeySchema.optional() });
export const aiProviderSchema = createAiProviderSchema.omit({ apiKey: true }).extend({
  id: z.string().uuid(),
  hasApiKey: z.boolean(),
});

export const saveAiModelSchema = z.object({
  name: nameSchema,
  modelId: z.string().trim().min(1, '请输入模型标识').max(160).regex(/^\S+$/, '模型标识不能包含空白字符'),
}).strict();
export const aiModelSchema = saveAiModelSchema.extend({ id: z.string().uuid() });

export const saveModelConfigSchema = z.object({
  name: nameSchema,
  providerId: z.string().uuid('请选择服务商'),
  modelCatalogId: z.string().uuid('请选择模型'),
}).strict();
export const modelConfigSchema = saveModelConfigSchema.extend({ id: z.string().uuid() });
export const modelSettingsSchema = z.object({
  providers: z.array(aiProviderSchema),
  models: z.array(aiModelSchema),
  configs: z.array(modelConfigSchema),
});
export const projectModelSelectionSchema = z.object({ modelConfigId: z.string().uuid().nullable() }).strict();

export type CreateAiProviderInput = z.infer<typeof createAiProviderSchema>;
export type UpdateAiProviderInput = z.infer<typeof updateAiProviderSchema>;
export type AiProvider = z.infer<typeof aiProviderSchema>;
export type SaveAiModelInput = z.infer<typeof saveAiModelSchema>;
export type AiModel = z.infer<typeof aiModelSchema>;
export type SaveModelConfigInput = z.infer<typeof saveModelConfigSchema>;
export type ModelConfig = z.infer<typeof modelConfigSchema>;
export type ModelSettings = z.infer<typeof modelSettingsSchema>;
