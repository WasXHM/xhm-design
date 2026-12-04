import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

function normalizeBasePath(input: string) {
  let value = input.trim();
  if (!value || /[?#\\\s]/.test(value)) throw new Error(`Invalid APP_BASE_PATH: ${input}`);
  if (!value.startsWith('/')) value = `/${value}`;
  if (!value.endsWith('/')) value = `${value}/`;
  if (value.includes('//')) throw new Error(`Invalid APP_BASE_PATH: ${input}`);
  for (const segment of value.split('/').filter(Boolean)) {
    const decoded = decodeURIComponent(segment);
    if (decoded === '.' || decoded === '..' || decoded.includes('/') || decoded.includes('\\')) {
      throw new Error(`Invalid APP_BASE_PATH segment: ${segment}`);
    }
  }
  return value;
}

export default defineConfig(({ mode }) => {
  const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));
  const env = { ...loadEnv(mode, repositoryRoot, ''), ...process.env };
  const base = normalizeBasePath(env.APP_BASE_PATH || '/');
  const basePrefix = base === '/' ? '' : base.slice(0, -1);
  const browserApiPrefix = `${basePrefix}/api`;

  return {
    base,
    plugins: [react(), tailwindcss()],
    server: {
      port: Number(env.WEB_PORT || 5173),
      strictPort: true,
      proxy: {
        [browserApiPrefix]: {
          target: `http://127.0.0.1:${env.API_PORT || 3000}`,
          changeOrigin: true,
          rewrite: requestPath => requestPath.slice(basePrefix.length) || '/',
        },
      },
    },
  };
});
