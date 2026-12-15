// Bound memory use before JSON parsing, retaining received text even if the stream fails.
export async function readResponseBody(response: Response, maxBytes: number) {
  const reader = response.body?.getReader();
  if (!reader) return { text: '', truncated: false, readError: undefined as unknown };
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  const chunks: string[] = [];
  let pending = '';
  const append = (text: string) => {
    pending += text;
    if (pending.length >= 64 * 1024) { chunks.push(pending); pending = ''; }
  };
  let bytes = 0;
  let truncated = false;
  let readError: unknown;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const remaining = maxBytes - bytes;
      if (value.byteLength > remaining) {
        append(decoder.decode(value.subarray(0, remaining), { stream: true }));
        truncated = true;
        await reader.cancel().catch(() => undefined);
        break;
      }
      bytes += value.byteLength;
      append(decoder.decode(value, { stream: true }));
    }
  } catch (error) {
    readError = error;
  } finally {
    reader.releaseLock();
  }
  // Do not manufacture a replacement character for a code point cut by a size limit.
  if (!truncated) append(decoder.decode());
  if (pending) chunks.push(pending);
  return { text: chunks.join(''), truncated, readError };
}

export function redactResponse(body: string, apiKey: string) {
  const variants = [...new Set([apiKey, JSON.stringify(apiKey).slice(1, -1)])].filter(Boolean).sort((a, b) => b.length - a.length);
  let text = body;
  for (const value of variants) {
    const replacement = value.length < 18 ? '*'.repeat(value.length) : '[REDACTED_API_KEY]';
    text = text.replaceAll(value, replacement);
  }
  return { text, redacted: text !== body };
}
