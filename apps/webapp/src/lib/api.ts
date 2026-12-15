import { apiErrorSchema } from '@xhm-design/contracts';
import type { ZodType, ZodTypeDef } from 'zod';

const baseUrl = import.meta.env.BASE_URL;
const basePrefix = baseUrl === '/' ? '' : baseUrl.slice(0, -1);

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly details?: unknown,
    public readonly requestId?: string,
  ) {
    super(message);
  }
}

export function apiUrl(path: string) {
  const businessPath = path.startsWith('/') ? path : `/${path}`;
  return `${basePrefix}/api/v1${businessPath}`;
}

async function execute(path: string, init?: RequestInit) {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      ...init,
      credentials: 'same-origin',
      headers: init?.body === undefined ? init?.headers : { 'Content-Type': 'application/json', ...init.headers },
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new ApiError('NETWORK_ERROR', '无法连接到 XHM_Design 服务。', 0);
  }

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const parsed = apiErrorSchema.safeParse(body);
    if (parsed.success) {
      throw new ApiError(
        parsed.data.error.code,
        parsed.data.error.message,
        response.status,
        parsed.data.error.details,
        parsed.data.error.requestId,
      );
    }
    throw new ApiError('HTTP_ERROR', `请求失败（${response.status}）。`, response.status);
  }
  return response;
}

export async function requestJson<T>(path: string, schema: ZodType<T, ZodTypeDef, unknown>, init?: RequestInit): Promise<T> {
  const response = await execute(path, init);
  return schema.parse(await response.json());
}

export async function requestEmpty(path: string, init?: RequestInit): Promise<void> {
  await execute(path, init);
}
