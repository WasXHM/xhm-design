import { modelAuditOptionsSchema, modelCallDetailSchema, modelCallListSchema, modelUsageListSchema, type ModelAuditQuery } from '@xhm-design/contracts';
import { apiUrl, requestJson } from '../../lib/api.js';

function queryString(query: ModelAuditQuery) {
  return new URLSearchParams(Object.entries(query).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)])).toString();
}
export const getModelCalls = (query: ModelAuditQuery, signal?: AbortSignal) => requestJson(`/model-settings/calls?${queryString(query)}`, modelCallListSchema, { signal });
export const getModelUsage = (query: ModelAuditQuery, signal?: AbortSignal) => requestJson(`/model-settings/usage?${queryString(query)}`, modelUsageListSchema, { signal });
export const getAuditOptions = (signal?: AbortSignal) => requestJson('/model-settings/audit-options', modelAuditOptionsSchema, { signal });
export const getModelCall = (id: string, signal?: AbortSignal) => requestJson(`/model-settings/calls/${encodeURIComponent(id)}`, modelCallDetailSchema, { signal });
export const modelCallResponseUrl = (id: string) => apiUrl(`/model-settings/calls/${encodeURIComponent(id)}/response`);
