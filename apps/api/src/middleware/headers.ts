import { SECURITY_HEADERS } from '@mcv/shared';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../env.ts';

/** Adds the security headers to every Worker response, including errors. */
export const securityHeaders = createMiddleware<AppEnv>(async (c, next) => {
  await next();
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) c.header(name, value);
  if (c.req.path === '/api' || c.req.path.startsWith('/api/')) {
    c.header('Cache-Control', 'no-store');
    // Opened by itself, an answer is saved and never shown as a page.
    c.header('Content-Disposition', 'attachment; filename="api.json"');
  }
});
