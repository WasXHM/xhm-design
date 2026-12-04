import { describe, expect, it } from 'vitest';
import { normalizeProjectPath } from './pathGuard.js';

describe('normalizeProjectPath', () => {
  it.each(['index.html', 'pages/login.html', 'styles/tokens.css'])('accepts %s', path => {
    expect(normalizeProjectPath(path)).toBe(path);
  });

  it.each(['../.env', '/etc/passwd', 'pages\\login.html', '.git/config', 'pages/%2e%2e/.env', 'app.exe'])(
    'rejects %s',
    path => expect(() => normalizeProjectPath(path)).toThrow(),
  );
});
