import { SECURITY_HEADERS } from '@mcv/shared';
import { describe, expect, it, vi } from 'vitest';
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

  it('marks answers as downloads, so none is ever shown as a page', async () => {
    expect((await get('/api/health')).headers.get('Content-Disposition')).toMatch(/^attachment/);
    expect((await get('/login')).headers.get('Content-Disposition')).toBeNull();
  });

  it('refuses other content types', async () => {
    const post = async (type: string, path = '/api/setup/status', method = 'POST') => {
      const headers = { Origin: 'https://vault.example', 'X-MCV': '1', 'Content-Type': type };
      const vars = { ...env, APP_ORIGIN: 'https://vault.example' };
      return (await createApp().request(path, { method, headers, body: '{}' }, vars)).status;
    };
    expect(await post('application/x-www-form-urlencoded')).toBe(415);
    expect(await post('text/plain')).toBe(415);
    expect(await post('application/json', '/api/files/x/parts/0', 'PUT')).toBe(415);
    expect(await post('Application/JSON; charset=utf-8', '/api/nope')).toBe(404);
  });

  it('hides error details', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = createApp();
    app.get('/api/boom', () => {
      throw new Error('secret-detail');
    });
    const res = await get('/api/boom', app);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('secret-detail');
    expect(log.mock.calls).toEqual([['Unexpected Error']]);
    log.mockRestore();
    expectSecurityHeaders(res);
  });

  it('serves the SPA for page paths but 404s missing build files', async () => {
    const page = await get('/login');
    expect(await page.text()).toContain('spa');
    expectSecurityHeaders(page);
    expect((await get('/assets/missing.js')).status).toBe(404);
  });
});
