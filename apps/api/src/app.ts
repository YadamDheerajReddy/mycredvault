import type { ApiError } from '@mcv/shared';
import { PART_CHARS } from '@mcv/shared/files-api';
import { MAX_VAULT_BODY_BYTES } from '@mcv/shared/vault-api';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from './env.ts';
import { ApiFault, invalid } from './lib/errors.ts';
import { contentType, csrf } from './middleware/guards.ts';
import { securityHeaders } from './middleware/headers.ts';
import { auth } from './routes/auth.ts';
import { files } from './routes/files.ts';
import { health } from './routes/health.ts';
import { security, settings } from './routes/security.ts';
import { setup } from './routes/setup.ts';
import { tools } from './routes/tools.ts';
import { vault } from './routes/vault.ts';

const limitBody = (maxSize: number) =>
  bodyLimit({
    maxSize,
    onError: () => {
      throw invalid();
    },
  });
const smallBody = limitBody(64 * 1024);
const vaultBody = limitBody(MAX_VAULT_BODY_BYTES);
const partBody = limitBody(PART_CHARS);

export function createApp() {
  const app = new Hono<AppEnv>();

  app.use(securityHeaders);
  app.use('/api/*', csrf, contentType, (c, next) => {
    const { path } = c.req;
    if (path.startsWith('/api/vault/')) return vaultBody(c, next);
    return (path.startsWith('/api/files/') ? partBody : smallBody)(c, next);
  });
  app.route('/api/health', health);
  app.route('/api/setup', setup);
  app.route('/api/auth', auth);
  app.route('/api/vault', vault);
  app.route('/api/files', files);
  app.route('/api/security', security);
  app.route('/api/settings', settings);
  app.route('/api/tools', tools);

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

  // Uniform errors: only an ApiFault's own message ever leaves the Worker.
  app.onError((err, c) => {
    // For the log of the Worker. Neither the message nor the address of the request:
    // a message may quote data, and an address may hold an id.
    if (!(err instanceof ApiFault)) console.error(`Unexpected ${err.name}`);
    else if (err.status === 403 && err.code === 'UNAUTHORIZED') console.warn('Request refused');
    const { code, status, message } =
      err instanceof ApiFault
        ? err
        : ({ code: 'INTERNAL', status: 500, message: 'Something went wrong.' } as const);
    return c.json<ApiError>({ ok: false, error: { code, message } }, status);
  });

  return app;
}
