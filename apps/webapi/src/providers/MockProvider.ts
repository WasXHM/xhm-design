import { candidateFileChangesSchema } from '@xhm-design/contracts';
import type { ProviderAdapter, ProviderRequest, ProviderResult } from './types.js';

function abortError() {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function wait(delayMs: number, signal: AbortSignal) {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(resolve, delayMs);
    signal.addEventListener('abort', () => {
      clearTimeout(timeout);
      reject(abortError());
    }, { once: true });
  });
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function updateHtml(content: string, instruction: string) {
  const label = escapeHtml(instruction.slice(0, 180));
  const title = escapeHtml(instruction.slice(0, 60));
  let next = content.replace(/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`);
  if (next === content && /<head(?:\s[^>]*)?>/i.test(next)) {
    next = next.replace(/<head(?:\s[^>]*)?>/i, match => `${match}\n    <title>${title}</title>`);
  }
  next = next.replace(/\s*<!-- xhm-design:mock:start -->[\s\S]*?<!-- xhm-design:mock:end -->/i, '');
  const marker = `
    <!-- xhm-design:mock:start -->
    <section data-xhm-design="mock" style="margin:32px auto;padding:20px;max-width:720px;border:1px solid currentColor;border-radius:16px">
      <p style="margin:0 0 8px;font-size:12px;letter-spacing:.12em;text-transform:uppercase;opacity:.62">AI design revision</p>
      <h2 style="margin:0;font:600 clamp(24px,4vw,42px)/1.1 system-ui,sans-serif">${label}</h2>
    </section>
    <!-- xhm-design:mock:end -->`;
  return /<\/body>/i.test(next) ? next.replace(/<\/body>/i, `${marker}\n  </body>`) : `${next}${marker}\n`;
}

export class MockProvider implements ProviderAdapter {
  readonly providerType = 'mock';
  readonly configured = true;

  constructor(
    readonly modelId = 'xhm-mock-v1',
    private readonly delayMs = 80,
  ) {}

  async generateFileChanges(input: ProviderRequest): Promise<ProviderResult> {
    input.onProgress?.('正在分析目标页面与关联文件');
    await wait(this.delayMs, input.signal);
    const targetPath = input.scope.type === 'PAGE'
      ? input.scope.targetPath
      : input.files.find(file => file.path.endsWith('.html'))?.path;
    const target = input.files.find(file => file.path === targetPath);
    if (!target || !target.path.endsWith('.html')) {
      throw new Error('Mock provider requires an HTML target in the supplied context.');
    }
    input.onProgress?.('正在生成可校验的文件变更');
    const result = candidateFileChangesSchema.parse({
      summary: `根据“${input.instruction.slice(0, 120)}”更新 ${target.path}`,
      operations: [{ type: 'upsert', path: target.path, content: updateHtml(target.content, input.instruction) }],
    });
    await input.onResponse?.({ body: JSON.stringify(result), httpStatus: null, contentType: 'application/json', complete: true, truncated: false, redacted: false });
    return result;
  }
}
