import { resolve } from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')] });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  API_HOST: z.string().min(1).default('127.0.0.1'),
  PREVIEW_PORT: z.coerce.number().int().min(1).max(65535).default(4174),
  PREVIEW_HOST: z.string().min(1).default('127.0.0.1'),
  DATABASE_HOST: z.string().min(1).default('127.0.0.1'),
  DATABASE_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  DATABASE_NAME: z.string().regex(/^[a-zA-Z0-9_]+$/).default('xhm_design'),
  DATABASE_USER: z.string().min(1).default('xhm_design'),
  DATABASE_PASSWORD: z.string().min(1).default('change_me'),
  BLOB_STORAGE_ROOT: z.string().min(1).default('./data'),
  CORS_ORIGIN: z.string().url().default('http://127.0.0.1:5173'),
  WORKBENCH_ORIGIN: z.string().url().default('http://127.0.0.1:5173'),
  PREVIEW_ORIGIN: z.string().url().default('http://127.0.0.1:4174'),
  PREVIEW_SESSION_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(600),
  MODEL_PROVIDER: z.enum(['mock', 'openai']).default('mock'),
  MODEL_ID: z.string().trim().min(1).default('xhm-mock-v1'),
  MODEL_BASE_URL: z.string().url().default('https://api.openai.com/v1'),
  MODEL_API_KEY: z.string().optional(),
  MODEL_ENCRYPTION_KEY: z.string().regex(/^[A-Za-z0-9+/]{43}=$/, 'MODEL_ENCRYPTION_KEY must be a base64-encoded 32-byte key').optional(),
  MODEL_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(600_000).default(300_000),
  MODEL_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(60_000).default(15_000),
  MODEL_HEADERS_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(600_000).default(60_000),
  MODEL_STREAM_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(600_000).default(120_000),
  MODEL_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(1_000).max(100_000).default(16_000),
  MODEL_MAX_CONTEXT_BYTES: z.coerce.number().int().min(16_384).max(10 * 1024 * 1024).default(512 * 1024),
  MODEL_MOCK_DELAY_MS: z.coerce.number().int().min(0).max(30_000).default(80),
  MODEL_DEBUG_CAPTURE: z.enum(['true', 'false']).optional(),
  MODEL_MAX_RESPONSE_BYTES: z.coerce.number().int().min(1024).max(256 * 1024 * 1024).default(32 * 1024 * 1024),
});

export const env = envSchema.parse(process.env);
export const blobStorageRoot = resolve(process.cwd(), env.BLOB_STORAGE_ROOT);
export const modelDebugCaptureEnabled = env.MODEL_DEBUG_CAPTURE === undefined
  ? env.NODE_ENV === 'development'
  : env.MODEL_DEBUG_CAPTURE === 'true';
