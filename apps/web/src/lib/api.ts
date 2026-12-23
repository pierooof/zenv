import type { ErrorCode, ErrorResponse } from '@zenv/shared';

export class ApiError extends Error {
  code: ErrorCode | 'NETWORK_ERROR';
  details: { path: string; code: string }[];

  constructor(code: ApiError['code'], message: string, details: ApiError['details'] = []) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

export async function api<T = void>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError('NETWORK_ERROR', 'No hay conexión con el servidor');
  }
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => undefined);
  if (res.ok) return data as T;
  const error = (data as ErrorResponse | undefined)?.error;
  throw new ApiError(error?.code ?? 'INTERNAL_ERROR', error?.message ?? 'Se ha producido un error interno', error?.details);
}
