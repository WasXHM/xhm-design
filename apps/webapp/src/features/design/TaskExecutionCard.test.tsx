import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { designTaskSchema } from '@xhm-design/contracts';
import { TaskExecutionCard } from './TaskExecutionCard.js';

const now = Date.parse('2026-12-15T04:00:30Z');
function task() {
  return designTaskSchema.parse({ id: 'd8a8d977-0948-4a5c-8853-603ed632b864', projectId: 'd8a8d977-0948-4a5c-8853-603ed632b865', conversationId: 'd8a8d977-0948-4a5c-8853-603ed632b866',
    scope: 'PROJECT', targetPath: null, baseRevisionId: 'd8a8d977-0948-4a5c-8853-603ed632b867', resultRevisionId: null, status: 'RUNNING', providerType: 'openai', modelId: 'fixture', errorCode: null, summary: null,
    cancelRequestedAt: null, startedAt: '2026-12-15T04:00:00Z', finishedAt: null, createdAt: '2026-12-15T04:00:00Z', updatedAt: '2026-12-15T04:00:00Z',
    streamEvents: [{ phase: 'receiving', eventType: 'response.output_text.delta', startedAt: '2026-12-15T04:00:00Z', lastActivityAt: '2026-12-15T04:00:10Z', observedAt: '2026-12-15T04:00:10Z', receivedBytes: 2048, outputCharacters: 100, eventCount: 3 }],
  });
}
afterEach(() => vi.useRealTimers());
describe('task execution display', () => {
  it('separates a healthy progress connection from a quiet upstream', () => {
    vi.useFakeTimers(); vi.setSystemTime(now);
    const html = renderToStaticMarkup(<TaskExecutionCard task={task()} message="正在接收结果" connection="进度连接正常" lastHeartbeat={now} />);
    expect(html).toContain('进度连接正常'); expect(html).toContain('等待模型响应'); expect(html).toContain('20');
    expect(html).toContain('<details'); expect(html).toContain('response.output_text.delta'); expect(html).toContain('2.0');
  });
  it('does not keep claiming a healthy progress connection after missing heartbeats', () => {
    vi.useFakeTimers(); vi.setSystemTime(now);
    const html = renderToStaticMarkup(<TaskExecutionCard task={task()} message="" connection="进度连接正常" lastHeartbeat={now - 45000} />);
    expect(html).toContain('进度连接未收到心跳'); expect(html).not.toContain('进度连接正常');
  });
  it('ends live connection indicators and freezes elapsed time for a failed task', () => {
    vi.useFakeTimers(); vi.setSystemTime(now);
    const value = { ...task(), status: 'FAILED' as const, finishedAt: '2026-12-15T04:00:25Z', errorCode: 'MODEL_RESPONSE_INTERRUPTED' };
    const html = renderToStaticMarkup(<TaskExecutionCard task={value} message="模型响应中断" connection="进度连接正常" lastHeartbeat={now} />);
    expect(html).toContain('25'); expect(html).toContain('MODEL_RESPONSE_INTERRUPTED'); expect(html).not.toContain('进度连接正常');
  });
});
