import type { paths } from '@lanefold/api-types';
import createClient, { type Middleware } from 'openapi-fetch';
import { authStore } from '../auth/auth-store';
import { ApiError, toApiError } from './errors';

export const clientId = crypto.randomUUID();

const attachIdentity: Middleware = {
  onRequest({ request }) {
    const token = authStore.token();
    if (token) request.headers.set('Authorization', `Bearer ${token}`);
    request.headers.set('X-Client-Id', clientId);
    return request;
  },
};

export const api = createClient<paths>({ baseUrl: '/' });
api.use(attachIdentity);

export async function unwrap<T>(request: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result: { data?: T; error?: unknown; response: Response };
  try {
    result = await request;
  } catch {
    throw new ApiError(0, 'NETWORK', 'Network error');
  }
  if (result.error !== undefined || result.data === undefined) {
    const error = toApiError(result.response.status, result.error);
    if (error.status === 401 && error.code !== 'INVALID_CREDENTIALS') authStore.signOut();
    throw error;
  }
  return result.data;
}

export async function unwrapEmpty(request: Promise<{ error?: unknown; response: Response }>): Promise<void> {
  let result: { error?: unknown; response: Response };
  try {
    result = await request;
  } catch {
    throw new ApiError(0, 'NETWORK', 'Network error');
  }
  if (result.error !== undefined) throw toApiError(result.response.status, result.error);
}
