import { describe, expect, it } from 'vitest';
import {
  candidateFileChangesSchema,
  commitFilesSchema,
  createDesignTaskSchema,
  createProjectSchema,
  importProjectSchema,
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
});

describe('design task contracts', () => {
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
