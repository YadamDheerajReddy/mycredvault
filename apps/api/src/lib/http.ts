import type { ApiOk } from '@mcv/shared';
import type { Context } from 'hono';
import type { z } from 'zod';
import type { AppEnv } from '../env.ts';
import { invalid } from './errors.ts';

export type Ctx = Context<AppEnv>;

export const ok = <T extends object>(c: Ctx, data: T) => c.json<ApiOk<T>>({ ok: true, data });

/** Parses the JSON body. The error never says which field was wrong. */
export async function body<S extends z.ZodType>(c: Ctx, schema: S): Promise<z.output<S>> {
  return valid(schema, await c.req.json().catch(() => undefined));
}

export function valid<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw invalid();
  return result.data;
}

/** Work that may finish after the answer was sent. */
export function later(c: Ctx, work: Promise<unknown>): void {
  c.executionCtx.waitUntil(work.catch(() => console.warn('Background work failed')));
}

/** Where a request came from, for the audit log and rate limits. */
export function client(c: Ctx) {
  const cf = c.req.raw.cf as { country?: string; city?: string } | undefined;
  return {
    ip: c.req.header('CF-Connecting-IP') ?? null,
    country: cf?.country ?? null,
    city: cf?.city ?? null,
    userAgent: c.req.header('User-Agent')?.slice(0, 512) ?? null,
  };
}

const BROWSERS = [
  ['Edg/', 'Edge'],
  ['OPR/', 'Opera'],
  ['Firefox/', 'Firefox'],
  ['Chrome/', 'Chrome'],
  ['Safari/', 'Safari'],
] as const;
const SYSTEMS = [
  ['Android', 'Android'],
  ['iPhone', 'iPhone'],
  ['iPad', 'iPad'],
  ['Windows', 'Windows'],
  ['Mac OS X', 'macOS'],
  ['Linux', 'Linux'],
] as const;

/** For example "Chrome on Windows". */
export function deviceLabel(userAgent: string | null): string {
  const find = (list: readonly (readonly [string, string])[]) =>
    list.find(([token]) => userAgent?.includes(token))?.[1];
  return `${find(BROWSERS) ?? 'Browser'} on ${find(SYSTEMS) ?? 'unknown system'}`;
}
