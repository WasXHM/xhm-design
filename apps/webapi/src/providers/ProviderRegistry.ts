import type { ModelStatus } from '@xhm-design/contracts';
import { env } from '../config/env.js';
import { MockProvider } from './MockProvider.js';
import { OpenAIProvider } from './OpenAIProvider.js';
import type { ProviderAdapter } from './types.js';
import { ProviderError } from './types.js';

export class ProviderRegistry {
  private readonly adapters = new Map<string, ProviderAdapter>();

  constructor(adapters: ProviderAdapter[], private readonly selectedProviderType: string) {
    for (const adapter of adapters) this.adapters.set(adapter.providerType, adapter);
  }

  getSelected() {
    const adapter = this.adapters.get(this.selectedProviderType);
    if (!adapter) {
      throw new ProviderError(503, 'MODEL_PROVIDER_UNAVAILABLE', `未注册模型 Provider：${this.selectedProviderType}`);
    }
    return adapter;
  }

  status(): ModelStatus {
    const adapter = this.getSelected();
    return {
      providerType: adapter.providerType,
      modelId: adapter.modelId,
      configured: adapter.configured,
      mode: adapter.providerType === 'mock' ? 'development' : 'external',
    };
  }
}

export const providerRegistry = new ProviderRegistry([
  new MockProvider(env.MODEL_PROVIDER === 'mock' ? env.MODEL_ID : 'xhm-mock-v1', env.MODEL_MOCK_DELAY_MS),
  new OpenAIProvider(
    env.MODEL_ID,
    env.MODEL_API_KEY,
    env.MODEL_BASE_URL,
    env.MODEL_REQUEST_TIMEOUT_MS,
    env.MODEL_MAX_OUTPUT_TOKENS,
    undefined,
    env.MODEL_MAX_RESPONSE_BYTES,
    { connectMs: env.MODEL_CONNECT_TIMEOUT_MS, headersMs: env.MODEL_HEADERS_TIMEOUT_MS, idleMs: env.MODEL_STREAM_IDLE_TIMEOUT_MS },
  ),
], env.MODEL_PROVIDER);
