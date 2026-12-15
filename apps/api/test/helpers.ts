/// <reference types="@cloudflare/vitest-plugin/types" />
import type { D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import type { ApiResponse } from '@mcv/shared';
import { expect, vi } from 'vitest';
import { createApp } from '../src/app.ts';
import type { Bindings } from '../src/env.ts';
import { client, ready, server } from '../src/generated/opaque.js';
import { decode, sha256Bytes } from '../src/lib/tokens.ts';
import { Authenticator } from './authenticator.ts';

export const testEnv = env as unknown as Bindings & { TEST_MIGRATIONS: D1Migration[] };
export const EMAIL = 'owner@example.com';
export const PASSWORD = 'correct horse battery staple';
export const SETUP_TOKEN = testEnv.SETUP_TOKEN as string;
export const DEVICE = 'd'.repeat(43);

await ready;
const bindings: Bindings = {
  ...testEnv,
  OPAQUE_SERVER_SETUP: server.createSetup(),
  TOTP_SEAL_KEY: 'k'.repeat(42) + 'A',
};

// Fast settings: the tests check the protocol, not the stretching.
const keyStretching = { 'argon2id-custom': { memory: 64, iterations: 1, parallelism: 1 } };

/** Stands in for Turnstile and Have I Been Pwned. */
export const network = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>((input) =>
  Promise.resolve(
    input.includes('siteverify')
      ? Response.json({ success: true })
      : new Response('0018A45C4D1DEF81644B54AB7F969B88D65:10'),
  ),
);
vi.stubGlobal('fetch', network);

/** Work the Worker does after it has answered. */
let background: Promise<unknown>[] = [];
export const settled = async () => {
  await Promise.all(background);
  background = [];
};

let browsers = 0;

/** A browser: keeps cookies, sends the right headers, has its own IP. */
export class Browser {
  cookie = '';
  lastCookieHeader = '';
  ip = `10.0.${browsers >> 8}.${browsers++ & 255}`;
  readonly app = createApp();
  env = bindings;

  async request(
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
    method = body === undefined ? 'GET' : 'POST',
  ) {
    const post = method !== 'GET';
    const res = await this.app.request(
      path,
      {
        method,
        headers: {
          'CF-Connecting-IP': this.ip,
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/150.0 Safari/537.36',
          ...(post && {
            Origin: testEnv.APP_ORIGIN,
            'X-MCV': '1',
            'Content-Type': typeof body === 'string' ? 'text/plain' : 'application/json',
          }),
          ...(this.cookie && { Cookie: this.cookie }),
          ...headers,
        },
        ...(post && { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      },
      this.env,
      {
        waitUntil: (work: Promise<unknown>) => background.push(work),
        passThroughOnException: () => undefined,
        props: {},
      },
    );
    const cookie = res.headers.get('Set-Cookie');
    if (cookie) {
      this.lastCookieHeader = cookie;
      const pair = cookie.split(';')[0] as string;
      this.cookie = pair.endsWith('=') ? '' : pair;
    }
    return res;
  }

  /** Expects success and returns `data`. */
  async call<T = Record<string, never>>(path: string, body?: unknown, method?: string): Promise<T> {
    const json: ApiResponse<T> = await (await this.request(path, body, {}, method)).json();
    if (!json.ok) throw new Error(`${json.error.code} ${json.error.message}`);
    return json.data;
  }

  /** Expects a failure and returns "STATUS CODE". */
  async fail(path: string, body?: unknown, method?: string): Promise<string> {
    const res = await this.request(path, body, {}, method);
    const json: ApiResponse<unknown> = await res.json();
    expect(json.ok).toBe(false);
    return json.ok ? 'ok' : `${res.status} ${json.error.code}`;
  }
}

export type Passkey = { ticket: string; options: { challenge: string } };
const envelope = (chars: number) =>
  `{"v":1,"alg":"xc20p","n":"${'n'.repeat(32)}","ct":"${'c'.repeat(chars)}"}`;
/** Stands in for HKDF(Recovery Key). The server gets its hash at sign-up. */
export const RECOVERY_PROOF = 'r'.repeat(42) + 'A';
export const recoveryKeys = {
  wrappedVkRecovery: envelope(64),
  recoveryVerifier: await sha256Bytes(decode(RECOVERY_PROOF)),
};
/** OPAQUE registration of a new password, as the browser does it. */
export async function newPassword(password: string, ask: (request: string) => Promise<string>) {
  const { clientRegistrationState, registrationRequest } = client.startRegistration({ password });
  const { registrationRecord } = client.finishRegistration({
    clientRegistrationState,
    registrationResponse: await ask(registrationRequest),
    password,
    keyStretching,
  });
  return { registrationRecord, wrappedVkKek: envelope(64) };
}

export async function register(browser: Browser, email = EMAIL, setupToken = SETUP_TOKEN) {
  const password = PASSWORD;
  const { clientRegistrationState, registrationRequest } = client.startRegistration({ password });
  const { registrationResponse, ticket } = await browser.call<{
    registrationResponse: string;
    ticket: string;
  }>('/api/setup/register/start', {
    setupToken,
    email,
    registrationRequest,
    turnstileToken: 'x',
  });
  const { registrationRecord } = client.finishRegistration({
    clientRegistrationState,
    registrationResponse,
    password,
    keyStretching,
  });
  return browser.call<{ user: { id: string }; passkey: Passkey }>('/api/setup/register/finish', {
    ticket,
    registrationRecord,
    wrappedVkKek: envelope(64),
    ...recoveryKeys,
    signingPublicKey: 's'.repeat(43),
    wrappedSigningKey: envelope(107),
  });
}

export async function addPasskey(
  browser: Browser,
  { ticket, options }: Passkey,
  key = new Authenticator(),
) {
  const attestation = await key.create(options);
  await browser.call('/api/auth/webauthn/register/verify', {
    ticket,
    deviceId: DEVICE,
    attestation,
  });
  return key;
}

/** Creates the owner and returns their passkey and a signed-in browser. */
export async function createOwner() {
  const browser = new Browser();
  const { user, passkey } = await register(browser);
  return { browser, userId: user.id, key: await addPasskey(browser, passkey) };
}

export const startLogin = (password = PASSWORD) => client.startLogin({ password });

/** Runs the password step. `finishLoginRequest` is null when the browser finds it wrong. */
export async function proveOpaque(browser: Browser, base: string, extra = {}, password = PASSWORD) {
  const { clientLoginState, startLoginRequest } = startLogin(password);
  const { loginResponse, ticket } = await browser.call<{ loginResponse: string; ticket: string }>(
    `${base}/start`,
    { startLoginRequest, ...extra },
  );
  const result = client.finishLogin({ clientLoginState, loginResponse, password, keyStretching });
  return { ticket, finishLoginRequest: result?.finishLoginRequest ?? null };
}

export const passwordStep = (browser: Browser, email = EMAIL, password = PASSWORD) =>
  proveOpaque(browser, '/api/auth/login', { email, turnstileToken: 'x' }, password);

export type Preauth = { preauthTicket: string; webauthnOptions: { challenge: string } };

export async function signIn(
  browser: Browser,
  key: Authenticator,
  deviceId = DEVICE,
  password = PASSWORD,
) {
  const proof = await passwordStep(browser, EMAIL, password);
  const step = await browser.call<Preauth>('/api/auth/login/finish', proof);
  return browser.call<{ user: { id: string }; keys: object }>('/api/auth/webauthn/auth/verify', {
    preauthTicket: step.preauthTicket,
    deviceId,
    assertion: await key.get(step.webauthnOptions),
  });
}

export async function stepUp(browser: Browser, key: Authenticator) {
  const { ticket, options } = await browser.call<Passkey>('/api/auth/stepup/options', {});
  await browser.call('/api/auth/stepup', { ticket, assertion: await key.get(options) });
}

export const rows = async <T = Record<string, unknown>>(sql: string) =>
  (await testEnv.DB.prepare(sql).all<T>()).results;

export async function wipeDatabase() {
  for (const table of [
    'audit_events',
    'users',
    'app_state',
    'auth_challenges',
    'rate_limits',
    'login_locks',
  ]) {
    await testEnv.DB.prepare(`DELETE FROM ${table}`).run();
  }
}
