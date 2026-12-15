import type { ModelAuditQuery } from '@xhm-design/contracts';
import { Op, QueryTypes, type CreationAttributes } from 'sequelize';
import { database } from '../config/database.js';
import { ModelCallModel } from '../models/ModelCall.js';

const aggregate = `COUNT(*) AS calls,
  COALESCE(SUM(status = 'SUCCEEDED'), 0) AS succeededCalls, COALESCE(SUM(status = 'FAILED'), 0) AS failedCalls,
  COALESCE(SUM(status = 'CANCELLED'), 0) AS cancelledCalls, COALESCE(SUM(status = 'INTERRUPTED'), 0) AS interruptedCalls,
  COALESCE(SUM(status = 'RUNNING'), 0) AS runningCalls, COALESCE(SUM(status = 'LEGACY'), 0) AS legacyCalls,
  COALESCE(SUM(total_tokens IS NULL), 0) AS unknownUsageCalls,
  COALESCE(SUM(input_tokens), 0) AS inputTokens, COALESCE(SUM(output_tokens), 0) AS outputTokens,
  COALESCE(SUM(total_tokens), 0) AS totalTokens, COALESCE(SUM(cached_input_tokens), 0) AS cachedInputTokens,
  COALESCE(SUM(cache_write_tokens), 0) AS cacheWriteTokens, COALESCE(SUM(reasoning_output_tokens), 0) AS reasoningOutputTokens`;
const group = 'provider_id, provider_type, provider_host, model_id';
function filter(query: ModelAuditQuery) {
  const parts: string[] = [];
  const replacements: Record<string, string | number | Date> = {};
  if (query.providerId === 'default') parts.push('provider_id IS NULL');
  else if (query.providerId) { parts.push('provider_id = :providerId'); replacements.providerId = query.providerId; }
  for (const [key, column] of [['modelId', 'model_id'], ['projectId', 'project_id'], ['conversationId', 'conversation_id'], ['status', 'status']] as const) {
    if (query[key]) { parts.push(`${column} = :${key}`); replacements[key] = query[key]; }
  }
  if (query.from) { parts.push('started_at >= :from'); replacements.from = new Date(query.from); }
  if (query.to) { parts.push('started_at < :to'); replacements.to = new Date(query.to); }
  return { where: parts.length ? `WHERE ${parts.join(' AND ')}` : '', replacements };
}
export const modelAuditRepository = {
  create: (input: CreationAttributes<ModelCallModel>) => ModelCallModel.create(input),
  update: async (id: string, values: Partial<CreationAttributes<ModelCallModel>>) => {
    const [count] = await ModelCallModel.update(values, { where: { id } });
    if (count === 0 && !await ModelCallModel.findByPk(id)) throw new Error('Audit record update failed');
  },
  get: (id: string) => ModelCallModel.findByPk(id),
  legacyBatch: (afterId: string) => ModelCallModel.findAll({
    where: { id: { [Op.gt]: afterId }, status: 'LEGACY', totalTokensSource: 'unavailable', responseId: { [Op.ne]: null } },
    order: [['id', 'ASC']], limit: 50,
  }),
  updateLegacyMetadata: (id: string, values: Pick<ModelCallModel, 'inputTokens' | 'outputTokens' | 'totalTokens' | 'cachedInputTokens' | 'cacheWriteTokens' | 'reasoningOutputTokens' | 'totalTokensSource' | 'returnedModelId' | 'upstreamResponseId'>) =>
    ModelCallModel.update(values, { where: { id, status: 'LEGACY', totalTokensSource: 'unavailable' } }),
  async list(query: ModelAuditQuery, grouped = false) {
    const { where, replacements } = filter(query);
    const pagination = { limit: query.pageSize, offset: (query.page - 1) * query.pageSize };
    return database.transaction(async transaction => {
      const options = { type: QueryTypes.SELECT as const, replacements, transaction };
      const [summary] = await database.query<Record<string, unknown>>(`SELECT ${aggregate} FROM model_calls ${where}`, options);
      if (!grouped) {
        const items = await database.query<ModelCallModel>(`SELECT * FROM model_calls ${where} ORDER BY started_at DESC, id DESC LIMIT :limit OFFSET :offset`, {
          ...options, replacements: { ...replacements, ...pagination }, model: ModelCallModel, mapToModel: true,
        });
        return { items, total: Number(summary.calls), summary };
      }
      const [count] = await database.query<{ total: number }>(`SELECT COUNT(*) AS total FROM (SELECT 1 FROM model_calls ${where} GROUP BY ${group}) groups_count`, options);
      const items = await database.query<Record<string, unknown>>(`SELECT provider_id AS providerId, provider_type AS providerType,
        provider_host AS providerHost, MAX(provider_name) AS providerName, model_id AS modelId, MAX(model_name) AS modelName,
        ${aggregate} FROM model_calls ${where} GROUP BY ${group}
        ORDER BY totalTokens DESC, providerId, providerType, providerHost, modelId LIMIT :limit OFFSET :offset`, {
        ...options, replacements: { ...replacements, ...pagination },
      });
      return { items, total: Number(count.total), summary };
    });
  },
  async options() {
    const providers = await database.query<{ id: string | null; name: string }>('SELECT provider_id AS id, MAX(provider_name) AS name FROM model_calls GROUP BY provider_id ORDER BY name', { type: QueryTypes.SELECT });
    const models = await database.query<{ modelId: string; name: string }>('SELECT model_id AS modelId, MAX(model_name) AS name FROM model_calls GROUP BY model_id ORDER BY name', { type: QueryTypes.SELECT });
    return { providers, models };
  },
  async recoverInterrupted() {
    await database.query(`UPDATE model_calls SET status = 'INTERRUPTED', error_code = 'CALL_INTERRUPTED',
      error_message = '服务重启，调用结果未确认。', finished_at = UTC_TIMESTAMP(3),
      duration_ms = GREATEST(0, TIMESTAMPDIFF(MICROSECOND, started_at, UTC_TIMESTAMP(3)) DIV 1000) WHERE status = 'RUNNING'`);
  },
};
