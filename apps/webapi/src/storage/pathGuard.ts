import { extname, posix } from 'node:path';
import { projectFileExtensions } from '@xhm-design/contracts';
import { AppError } from '../errors/AppError.js';

const allowedExtensions = new Set<string>(projectFileExtensions);
const reservedRoots = new Set(['.git', '.env', '.ssh', 'node_modules']);
const mimeTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

export function normalizeProjectPath(input: string): string {
  const value = input.normalize('NFC');
  if (!value || value.length > 512 || value.trim() !== value) {
    throw new AppError(400, 'INVALID_PATH', '文件路径为空、过长或包含首尾空白。');
  }
  const hasControlCharacters = [...value].some(character => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
  if (/^[a-zA-Z]:/.test(value) || value.startsWith('/') || value.includes('\\') || hasControlCharacters) {
    throw new AppError(400, 'INVALID_PATH', '文件路径必须是安全的项目内相对路径。');
  }
  if (/%(?:2e|2f|5c|00)/i.test(value)) {
    throw new AppError(400, 'INVALID_PATH', '文件路径包含不允许的编码字符。');
  }

  const segments = value.split('/');
  if (segments.some(segment => !segment || segment === '.' || segment === '..')) {
    throw new AppError(400, 'INVALID_PATH', '文件路径包含无效的路径段。');
  }
  if (reservedRoots.has(segments[0].toLowerCase())) {
    throw new AppError(400, 'INVALID_PATH', '文件路径指向保留目录或配置。');
  }

  const normalized = posix.normalize(value);
  const extension = extname(normalized).toLowerCase();
  if (normalized !== value || !allowedExtensions.has(extension)) {
    throw new AppError(422, 'CHANGE_REJECTED', '该文件路径或类型不在允许范围内。');
  }
  return normalized;
}

export function mimeTypeForPath(path: string): string {
  return mimeTypes[extname(path).toLowerCase()] ?? 'application/octet-stream';
}

export function assertTextPath(path: string): void {
  if (!['.html', '.css', '.js', '.json'].includes(extname(path).toLowerCase())) {
    throw new AppError(422, 'CHANGE_REJECTED', '文本接口仅支持 HTML、CSS、JavaScript 和 JSON 文件。');
  }
}
