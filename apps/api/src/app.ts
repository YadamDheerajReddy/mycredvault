import type { ApiError } from '@mcv/shared';
import { Hono } from 'hono';
import type { AppEnv } from './env.ts';
import { securityHeaders } from './middleware/headers.ts';
import { health } from './routes/health.ts';

export function createApp() {
  const app = new Hono<AppEnv>();

  app.use(securityHeaders);
  app.route('/api/health', health);

  app.notFound((c) => {
    const { path } = c.req;
    // Non-API page requests that reach the Worker (no browser navigation headers,
    // e.g. link checkers) still get the SPA. A missing build file must be a real 404.
    if (path !== '/api' && !path.startsWith('/api/') && !path.startsWith('/assets/')) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.json<ApiError>(
      { ok: false, error: { code: 'NOT_FOUND', message: 'Not found.' } },
      404,
    );
  });

  // Uniform error: no stack trace or message ever leaves the Worker.
  app.onError((_err, c) =>
    c.json<ApiError>(
      { ok: false, error: { code: 'INTERNAL', message: 'Something went wrong.' } },
      500,
    ),
  );

  return app;
}
