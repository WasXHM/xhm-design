import type { ModelStreamProgress } from '@xhm-design/contracts';
import { ProviderError } from './types.js';

const publicEvents = new Set(['response.created', 'response.in_progress', 'response.output_text.delta',
  'response.output_text.done', 'response.completed', 'response.incomplete', 'response.failed', 'error']);

// Only aggregate metadata leaves this reader. Code and reasoning stay in the server-side capture.
export async function readResponseStream(response: Response, maxBytes: number,
  progress: ModelStreamProgress, publish: (force?: boolean) => Promise<void>) {
  const reader = response.body?.getReader();
  if (!reader) throw new ProviderError(502, 'MODEL_RESPONSE_INTERRUPTED', '模型响应没有可读取的数据流。', true);
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let buffer = '';
  let data: string[] = [];
  let terminal: unknown;
  const output: string[] = [];
  let failure: unknown;
  let truncated = false;
  let ended = false;
  const dispatch = async () => {
    if (!data.length) return;
    const payload = data.join('\n');
    data = [];
    if (payload === '[DONE]') return;
    let event: Record<string, unknown>;
    try { event = JSON.parse(payload); } catch {
      throw new ProviderError(502, 'MODEL_STREAM_INVALID', '模型返回了无法解析的流事件。');
    }
    if (!event || typeof event !== 'object' || typeof event.type !== 'string') {
      throw new ProviderError(502, 'MODEL_STREAM_INVALID', '模型流事件缺少类型。');
    }
    if (event.response && typeof event.response === 'object') terminal = event.response;
    progress.eventCount++;
    progress.eventType = publicEvents.has(event.type) ? event.type : 'upstream.event';
    if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
      progress.outputCharacters += event.delta.length;
      output.push(event.delta);
    }
    if (['response.completed', 'response.incomplete', 'response.failed'].includes(event.type)) {
      terminal = event.response;
      if (event.type === 'response.completed' && terminal && typeof terminal === 'object'
        && !('output' in terminal) && !('output_text' in terminal)) terminal = { ...terminal, output_text: output.join('') };
      ended = true;
      progress.phase = event.type === 'response.completed' ? 'completed' : 'failed';
      if (event.type !== 'response.completed') {
        const reason = (event.response as { incomplete_details?: { reason?: string } } | undefined)?.incomplete_details?.reason;
        failure = new ProviderError(422, reason === 'max_output_tokens' ? 'MODEL_OUTPUT_LIMIT' : 'MODEL_OUTPUT_INVALID',
          reason === 'max_output_tokens' ? '模型输出达到 Token 上限，未提交不完整结果。' : '模型未完成生成，结果未提交。');
      }
    } else if (event.type === 'error') {
      ended = true;
      progress.phase = 'failed';
      failure = new ProviderError(502, 'MODEL_PROVIDER_ERROR', '模型流返回错误，结果未提交。');
    }
    await publish(ended || event.type === 'response.created');
  };
  try {
    while (!ended) {
      const { value, done } = await reader.read();
      if (done) break;
      progress.lastActivityAt = new Date().toISOString();
      progress.phase = 'receiving';
      const remaining = maxBytes - progress.receivedBytes;
      progress.receivedBytes += value.byteLength;
      if (value.byteLength > remaining) {
        chunks.push(decoder.decode(value.subarray(0, Math.max(0, remaining)), { stream: true }));
        truncated = true;
        throw new ProviderError(502, 'MODEL_RESPONSE_TOO_LARGE', '模型流超过响应大小限制，未提交结果。');
      }
      const text = decoder.decode(value, { stream: true });
      chunks.push(text);
      buffer += text;
      // SSE supports LF, CRLF and CR, including delimiters split across chunks.
      while (!ended) {
        const match = /[\r\n]/.exec(buffer);
        if (!match) break;
        const index = match.index;
        if (buffer[index] === '\r' && index === buffer.length - 1) break;
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + (buffer.slice(index, index + 2) === '\r\n' ? 2 : 1));
        if (!line) await dispatch();
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      }
      await publish();
    }
    if (!ended) throw new ProviderError(502, 'MODEL_RESPONSE_INTERRUPTED', '模型流已断开，但未收到完成事件，结果未提交。', true);
  } catch (error) { failure = error; }
  finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return { text: chunks.join(''), responseBody: terminal, readError: failure, truncated, complete: ended && !failure };
}
