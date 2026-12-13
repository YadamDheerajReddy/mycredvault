import { SECURITY_HEADERS } from '@mcv/shared';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import type { Bindings } from '../src/env.ts';

const env = {
  ASSETS: { fetch: () => Promise.resolve(new Response('<html>spa</html>')) },
} as unknown as Bindings;

const get = (path: string, app = createApp()) => app.request(path, {}, env);

function expectSecurityHeaders(res: Response) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    expect(res.headers.get(name), name).toBe(value);
  }
}

describe('worker', () => {
  it('reports health with security headers and no caching', async () => {
    const res = await get('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, data: { status: 'ok' } });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expectSecurityHeaders(res);
  });

  it('returns the uniform error for unknown API routes', async () => {
    const res = await get('/api/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      ok: false,
      error: { code: 'NOT_FOUND', message: 'Not found.' },
    });
    expectSecurityHeaders(res);
  });

  it('hides error details', async () => {
    const app = createApp();
    app.get('/api/boom', () => {
      throw new Error('secret-detail');
    });
    const res = await get('/api/boom', app);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('secret-detail');
    expectSecurityHeaders(res);
  });

  it('serves the SPA for page paths but 404s missing build files', async () => {
    const page = await get('/login');
    expect(await page.text()).toContain('spa');
    expectSecurityHeaders(page);
    expect((await get('/assets/missing.js')).status).toBe(404);
  });
});
