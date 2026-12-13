import type { ApiResponse, Health } from '@mcv/shared';

export async function getHealth(signal: AbortSignal): Promise<boolean> {
  const res = await fetch('/api/health', { signal });
  if (!res.ok) return false;
  const body = (await res.json()) as ApiResponse<Health>;
  return body.ok;
}
