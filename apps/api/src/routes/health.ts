import type { ApiOk, Health } from '@mcv/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../env.ts';

export const health = new Hono<AppEnv>().get('/', (c) =>
  c.json<ApiOk<Health>>({ ok: true, data: { status: 'ok' } }),
);
