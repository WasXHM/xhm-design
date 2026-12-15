import { describe, expect, it } from 'vitest';
import {
  candidateFileChangesSchema,
  commitFilesSchema,
  conversationMessageSchema,
  createDesignTaskSchema,
  createProjectSchema,
  importProjectSchema,
  renameFileSchema,
} from './index.js';

describe('project contracts', () => {
  it('trims a valid project name', () => {
    expect(createProjectSchema.parse({ name: '  夜语设计  ' })).toEqual({ name: '夜语设计' });
  });

  it('rejects a delete operation with content', () => {
    const parsed = commitFilesSchema.safeParse({
      baseRevisionId: 'a56c7d7c-5fc4-4a7a-8107-8416bde1a15f',
      source: 'MANUAL',
      summary: '删除文件',
      operations: [{ type: 'delete', path: 'index.html', content: 'unexpected' }],
    });

    expect(parsed.success).toBe(false);
  });

  it('accepts a folder import while preserving relative paths', () => {
    const parsed = importProjectSchema.parse({
      name: '  已有页面  ',
      files: [
        { path: 'index.html', contentBase64: Buffer.from('<h1>首页</h1>').toString('base64') },
        { path: 'styles/site.css', contentBase64: Buffer.from('body{}').toString('base64') },
      ],
    });
    expect(parsed.name).toBe('已有页面');
    expect(parsed.files.map(file => file.path)).toEqual(['index.html', 'styles/site.css']);
  });

  it('rejects malformed folder import content', () => {
    expect(importProjectSchema.safeParse({
      name: '损坏项目',
      files: [{ path: 'index.html', contentBase64: 'not base64' }],
    }).success).toBe(false);
  });

  it('accepts only a filename for renaming within the current directory', () => {
    const input = { baseRevisionId: 'a56c7d7c-5fc4-4a7a-8107-8416bde1a15f', path: 'pages/home.html', name: ' 首页.html ' };
    expect(renameFileSchema.parse(input).name).toBe('首页.html');
    for (const name of ['', ' ', '.', '..', '../other.html', 'pages/other.html', 'pages\\other.html', `${'a'.repeat(256)}.html`]) {
      expect(renameFileSchema.safeParse({ ...input, name }).success).toBe(false);
    }
    expect(renameFileSchema.safeParse({ ...input, content: 'unexpected' }).success).toBe(false);
  });
});

describe('design task contracts', () => {
  it('preserves historical scope and distinguishes unknown scope from project scope', () => {
    const message = {
      id: 'c22470b1-1dc4-4e10-942a-0a349c882ca9',
      conversationId: '096d008a-4a2e-49f8-8e30-c217185d1e58',
      role: 'user', content: '修改说明', taskId: null, createdAt: '2026-12-13T10:00:00Z',
    };
    expect(conversationMessageSchema.parse(message).taskScope).toBeNull();
    expect(conversationMessageSchema.parse({ ...message, taskScope: { type: 'PROJECT' } }).taskScope).toEqual({ type: 'PROJECT' });
    expect(conversationMessageSchema.parse({ ...message, taskScope: { type: 'PAGE', targetPath: 'pages/shop/index.html' } }).taskScope)
      .toEqual({ type: 'PAGE', targetPath: 'pages/shop/index.html' });
    expect(conversationMessageSchema.safeParse({ ...message, taskScope: { type: 'PAGE' } }).success).toBe(false);
  });

  it('accepts a page-scoped task', () => {
    const input = createDesignTaskSchema.parse({
      baseRevisionId: 'a56c7d7c-5fc4-4a7a-8107-8416bde1a15f',
      instruction: '  将标题改得更安静  ',
      scope: { type: 'PAGE', targetPath: 'index.html' },
    });
    expect(input.instruction).toBe('将标题改得更安静');
  });

  it('rejects provider output without executable operations', () => {
    expect(candidateFileChangesSchema.safeParse({ summary: '只给建议', operations: [] }).success).toBe(false);
  });
});
