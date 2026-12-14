import type { ApiErrorCode, ApiResponse } from '@mcv/shared';

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

export class ApiFailure extends Error {
  readonly code: ApiErrorCode | 'OFFLINE';

  constructor(code: ApiErrorCode | 'OFFLINE', message: string) {
    super(message);
    this.code = code;
  }
}

/** Calls our API: GET without a body, POST with one, unless told otherwise. Throws ApiFailure. */
export async function api<T>(path: string, body?: object | string, method?: Method): Promise<T> {
  const res = await request(path, body, method);
  // Anything that is not our JSON means a proxy or the network got in the way.
  const json = (await res.json().catch(() => null)) as ApiResponse<T> | null;
  if (!json) throw new ApiFailure('INTERNAL', 'Something went wrong. Try again.');
  if (!json.ok) throw new ApiFailure(json.error.code, json.error.message);
  return json.data;
}

/** The raw response, for endpoints that return text. */
export async function request(
  path: string,
  body?: object | string,
  method: Method = body === undefined ? 'GET' : 'POST',
): Promise<Response> {
  const text = typeof body === 'string';
  try {
    return await fetch(`/api${path}`, {
      method,
      ...(method !== 'GET' && {
        headers: { 'Content-Type': text ? 'text/plain' : 'application/json', 'X-MCV': '1' },
      }),
      ...(body !== undefined && { body: text ? body : JSON.stringify(body) }),
    });
  } catch {
    throw new ApiFailure('OFFLINE', "You're offline. Check your connection and try again.");
  }
}
