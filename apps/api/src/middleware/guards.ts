import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../env.ts';
import { forbidden, needsStepup, signedOut } from '../lib/errors.ts';
import { limit } from '../lib/ratelimit.ts';
import { loadSession, stepupActive } from '../lib/sessions.ts';

/** Every non-GET request must come from our own page (TRD §4.4). */
export const csrf = createMiddleware<AppEnv>(async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    const sameOrigin = c.req.header('Origin') === c.env.APP_ORIGIN;
    if (!sameOrigin || c.req.header('X-MCV') !== '1') throw forbidden();
  }
  await next();
});

export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  const session = await loadSession(c);
  if (!session) throw signedOut();
  c.set('session', session);
  await next();
});

/** For sensitive actions: a passkey check within the last 5 minutes. */
export const requireStepup = createMiddleware<AppEnv>(async (c, next) => {
  if (!stepupActive(c.get('session'))) throw needsStepup();
  await next();
});

/** 300 requests a minute (TRD §6.3). Use after requireSession. */
export const limitSession = createMiddleware<AppEnv>(async (c, next) => {
  await limit(c, 'vault', c.get('session').id);
  await next();
});
