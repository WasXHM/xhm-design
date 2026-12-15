import type { TokenUsage } from '@xhm-design/contracts';

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function tokens(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
function identifier(value: unknown, length: number) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, length) : null;
}
export function responseMetadata(value: unknown) {
  const body = object(value);
  const raw = object(body.usage);
  const inputTokens = tokens(raw.input_tokens) ?? tokens(raw.prompt_tokens);
  const outputTokens = tokens(raw.output_tokens) ?? tokens(raw.completion_tokens);
  const reported = tokens(raw.total_tokens);
  const calculated = inputTokens !== null && outputTokens !== null ? tokens(inputTokens + outputTokens) : null;
  const inputDetails = object(raw.input_tokens_details ?? raw.prompt_tokens_details);
  const outputDetails = object(raw.output_tokens_details ?? raw.completion_tokens_details);
  const usage: TokenUsage = {
    inputTokens, outputTokens, totalTokens: reported ?? calculated,
    cachedInputTokens: tokens(inputDetails.cached_tokens), cacheWriteTokens: tokens(inputDetails.cache_write_tokens),
    reasoningOutputTokens: tokens(outputDetails.reasoning_tokens),
    totalTokensSource: reported !== null ? 'reported' : calculated !== null ? 'calculated' : 'unavailable',
  };
  return { usage, returnedModelId: identifier(body.model, 160), upstreamResponseId: identifier(body.id, 255) };
}

export const emptyTokenUsage: TokenUsage = responseMetadata(null).usage;
