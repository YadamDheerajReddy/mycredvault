import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { network as ipNetwork } from '../src/lib/ratelimit.ts';
import { Authenticator } from './authenticator.ts';
import {
  addPasskey,
  Browser,
  createOwner,
  DEVICE,
  EMAIL,
  network,
  passwordStep,
  type Preauth,
  proveOpaque,
  recoveryKeys,
  register,
  rows,
  SETUP_TOKEN,
  signIn,
  startLogin,
  stepUp,
  testEnv,
  wipeDatabase,
} from './helpers.ts';

const MINUTE = 60_000;
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const session = async (browser: Browser) =>
  (await browser.call<{ session: { recoveryKitConfirmed: boolean } | null }>('/api/auth/session'))
    .session;
const eventTypes = async () =>
  (await rows<{ type: string }>('SELECT type FROM audit_events')).map((row) => row.type);

beforeEach(async () => {
  await wipeDatabase();
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('setup', () => {
  const status = (browser: Browser, setupToken = SETUP_TOKEN) =>
    browser.call('/api/setup/status', { setupToken });

  it('creates the owner once, then closes', async () => {
    const browser = new Browser();
    expect(await status(browser)).toEqual({ open: true });

    const { passkey } = await register(browser);
    expect(await rows('SELECT status FROM users')).toEqual([{ status: 'pending' }]);
    expect(browser.cookie).toBe('');

    await addPasskey(browser, passkey);
    expect(await rows('SELECT status FROM users')).toEqual([{ status: 'active' }]);
    expect(await session(browser)).toMatchObject({ user: { email: EMAIL } });
    expect(await status(browser)).toEqual({ open: false });
    await expect(register(browser, 'other@example.com')).rejects.toThrow('NOT_FOUND');
  });

  it('needs the exact setup token', async () => {
    const browser = new Browser();
    expect(await status(browser, SETUP_TOKEN.slice(1))).toEqual({ open: false });
    await expect(register(browser, EMAIL, 'wrong')).rejects.toThrow('NOT_FOUND');
    // A missing or short secret must not leave setup open.
    browser.env = { ...browser.env, SETUP_TOKEN: 'short' };
    expect(await status(browser, 'short')).toEqual({ open: false });
    delete browser.env.SETUP_TOKEN;
    expect(await status(browser, 'undefined')).toEqual({ open: false });
  });

  it('can start again after being abandoned', async () => {
    const browser = new Browser();
    const first = await register(browser);
    const second = await register(browser);
    expect(await rows('SELECT id FROM users')).toEqual([{ id: second.user.id }]);
    await expect(addPasskey(browser, first.passkey)).rejects.toThrow('NOT_FOUND');
    await addPasskey(browser, second.passkey);
  });

  it('a passkey ticket works once', async () => {
    const browser = new Browser();
    const { passkey } = await register(browser);
    const key = await addPasskey(browser, passkey);
    await expect(addPasskey(browser, passkey, key)).rejects.toThrow('UNAUTHORIZED');
  });

  it('a pending account cannot sign in', async () => {
    const browser = new Browser();
    await register(browser);
    expect((await passwordStep(browser)).finishLoginRequest).toBeNull();
  });
});

describe('login', () => {
  it('needs the password and the passkey, and returns the wrapped keys', async () => {
    const { key, userId } = await createOwner();
    const browser = new Browser();
    const result = await signIn(browser, key);
    expect(result.user.id).toBe(userId);
    expect(Object.keys(result.keys).sort()).toEqual([
      'kdfVersion',
      'signingPublicKey',
      'wrappedSigningKey',
      'wrappedVkKek',
    ]);
    expect(browser.lastCookieHeader).toMatch(/^__Host-mcv_s=[\w-]{43};/);
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) {
      expect(browser.lastCookieHeader).toContain(flag);
    }
    expect(await eventTypes()).toContain('auth.login.success');
  });

  it('never stores the session token or the password', async () => {
    const { browser } = await createOwner();
    const token = browser.cookie.split('=')[1] as string;
    const tables = ['sessions', 'users', 'auth_challenges', 'audit_events', 'devices'];
    const dump = JSON.stringify(await Promise.all(tables.map((t) => rows(`SELECT * FROM ${t}`))));
    expect(dump).toContain(EMAIL);
    expect(dump).not.toContain(token);
    expect(dump).not.toContain('correct horse');
  });

  it('answers an unknown email exactly like a wrong password', async () => {
    await createOwner();
    const shape = async (email: string) => {
      const browser = new Browser();
      const start = await browser.request('/api/auth/login/start', {
        email,
        startLoginRequest: startLogin('wrong password').startLoginRequest,
        turnstileToken: 'x',
      });
      const { data } = await start.json<{ data: { loginResponse: string; ticket: string } }>();
      const finish = await browser.request('/api/auth/login/finish', {
        ticket: data.ticket,
        finishLoginRequest: 'A'.repeat(86),
      });
      return {
        status: [start.status, finish.status],
        sizes: [data.loginResponse.length, data.ticket.length],
        body: await finish.text(),
      };
    };
    const known = await shape(EMAIL);
    expect(known.status).toEqual([200, 401]);
    expect(await shape('nobody@example.com')).toEqual(known);
    // Both cases also write the same log entry, so neither answers faster.
    const failed = "SELECT user_id IS NULL AS unknown FROM audit_events WHERE type LIKE '%failed'";
    expect(await rows(failed)).toEqual([{ unknown: 0 }, { unknown: 1 }]);
  });

  it('locks after 10 guesses, even if the browser never reports them', async () => {
    const { key } = await createOwner();
    const guess = (email: string) =>
      new Browser()
        .call('/api/auth/login/start', {
          email,
          startLoginRequest: startLogin('guess').startLoginRequest,
          turnstileToken: 'x',
        })
        .then(() => 'ok')
        .catch((error: Error) => error.message);
    const guesses = async (email: string) => {
      const results: string[] = [];
      for (let i = 0; i < 12; i++) results.push(await guess(email));
      return results;
    };
    const locked = (minutes: number) =>
      `LOCKED Too many attempts. Try again in ${minutes} minutes.`;
    const expected = [...Array<string>(10).fill('ok'), locked(15), locked(15)];

    expect(await guesses(EMAIL)).toEqual(expected);
    // Unknown emails lock the same way, so a lockout reveals nothing.
    expect(await guesses('nobody@example.com')).toEqual(expected);
    expect(await eventTypes()).toContain('auth.lockout');

    // Even the right password is refused until the lock ends. The next lock is longer.
    await expect(signIn(new Browser(), key)).rejects.toThrow('LOCKED');
    later(15 * MINUTE + 1000);
    expect((await guesses(EMAIL)).at(-1)).toBe(locked(30));
    later(31 * MINUTE);
    await signIn(new Browser(), key);
    expect(await rows('SELECT * FROM login_locks WHERE strikes > 1')).toEqual([]);
  });

  it('a correct password resets the counter', async () => {
    const { key } = await createOwner();
    for (let i = 0; i < 9; i++) await signIn(new Browser(), key);
    expect(await rows("SELECT * FROM rate_limits WHERE scope = 'login_acct'")).toEqual([]);
  });

  it('limits attempts per IP address', async () => {
    const browser = new Browser();
    for (let i = 0; i < 5; i++) await passwordStep(browser, `user${i}@example.com`);
    await expect(passwordStep(browser)).rejects.toThrow('RATE_LIMITED');
    later(2 * MINUTE);
    await passwordStep(browser);
  });

  it('logs failed passwords, reported or not', async () => {
    const { userId } = await createOwner();
    const browser = new Browser();
    const proof = await passwordStep(browser, EMAIL, 'wrong password');
    expect(proof.finishLoginRequest).toBeNull();
    expect(await browser.fail('/api/auth/login/finish', proof)).toBe('401 UNAUTHORIZED');
    await passwordStep(browser, EMAIL, 'wrong password'); // never finished
    later(2 * MINUTE);
    await passwordStep(browser, 'nobody@example.com');
    const failed = await rows<{ user_id: string; detail: string }>(
      `SELECT user_id, detail FROM audit_events
       WHERE type = 'auth.login.failed' AND user_id = '${userId}' ORDER BY created_at`,
    );
    expect(failed.map((row) => (JSON.parse(row.detail) as { reason: string }).reason)).toEqual([
      'password',
      'unfinished',
    ]);
  });

  it('tickets expire, work once and cannot be swapped between steps', async () => {
    const { key } = await createOwner();
    const browser = new Browser();
    const finish = '/api/auth/login/finish';

    const late = await passwordStep(browser);
    later(61_000);
    expect(await browser.fail(finish, late)).toBe('401 UNAUTHORIZED');

    const proof = await passwordStep(browser);
    const step = await browser.call<Preauth>(finish, proof);
    expect(await browser.fail(finish, proof)).toBe('401 UNAUTHORIZED');
    const swapped = { ...proof, ticket: step.preauthTicket };
    expect(await browser.fail(finish, swapped)).toBe('401 UNAUTHORIZED');

    const verify = '/api/auth/webauthn/auth/verify';
    const request = {
      preauthTicket: step.preauthTicket,
      deviceId: DEVICE,
      assertion: await key.get(step.webauthnOptions),
    };
    await browser.call(verify, request);
    expect(await browser.fail(verify, request)).toBe('401 UNAUTHORIZED');
  });

  it('stops when Turnstile fails or is unreachable', async () => {
    const browser = new Browser();
    network.mockResolvedValueOnce(Response.json({ success: false }));
    await expect(passwordStep(browser)).rejects.toThrow("couldn't verify this browser");
    network.mockRejectedValueOnce(new Error('down'));
    await expect(passwordStep(browser)).rejects.toThrow("couldn't verify this browser");
  });
});

describe('passkeys', () => {
  it.each<[string, (key: Authenticator) => void]>([
    ['another website', (key) => (key.origin = 'https://evil.example')],
    ['another domain', (key) => (key.rpId = 'evil.example')],
    ['a device that did not check the user', (key) => (key.userVerified = false)],
    ['a cloned key with an old counter', (key) => (key.counter = 2)],
  ])('rejects %s', async (_name, change) => {
    const { key } = await createOwner();
    key.counter = 5;
    await signIn(new Browser(), key);
    change(key);
    await expect(signIn(new Browser(), key)).rejects.toThrow("couldn't verify that passkey");
  });

  it("rejects someone else's passkey, and the ticket dies after 10 tries", async () => {
    await createOwner();
    const stranger = new Authenticator();
    await stranger.create({ challenge: 'x' });
    const browser = new Browser();
    const proof = await passwordStep(browser);
    const step = await browser.call<Preauth>('/api/auth/login/finish', proof);
    for (let i = 0; i < 12; i++) {
      const result = await browser.fail('/api/auth/webauthn/auth/verify', {
        preauthTicket: step.preauthTicket,
        deviceId: DEVICE,
        assertion: await stranger.get(step.webauthnOptions),
      });
      expect(result).toBe('401 UNAUTHORIZED');
    }
    expect(await rows("SELECT attempts FROM auth_challenges WHERE kind = 'webauthn_auth'")).toEqual(
      [{ attempts: 10 }],
    );
  });

  it('adding another passkey needs a recent passkey check', async () => {
    const { browser, key } = await createOwner();
    later(6 * MINUTE);
    const options = '/api/auth/webauthn/register/options';
    expect(await browser.fail(options, {})).toBe('403 STEPUP_REQUIRED');
    await stepUp(browser, key);
    const creation = await browser.call<Parameters<typeof addPasskey>[1]>(options, {});
    // Phones refuse a passkey without a display name after the QR code is scanned.
    expect(creation.options).toMatchObject({ user: { name: EMAIL, displayName: EMAIL } });
    const second = await addPasskey(browser, creation);
    await signIn(new Browser(), second);
  });

  it('a passkey ticket for a live account is useless without its session', async () => {
    const { browser } = await createOwner();
    const ticket = await browser.call<Parameters<typeof addPasskey>[1]>(
      '/api/auth/webauthn/register/options',
      {},
    );
    await expect(addPasskey(new Browser(), ticket)).rejects.toThrow('UNAUTHORIZED');
  });
});

describe('sessions', () => {
  it('logout ends the session on the server', async () => {
    const { browser } = await createOwner();
    const stolen = browser.cookie;
    await browser.call('/api/auth/logout', {});
    expect(browser.cookie).toBe('');
    browser.cookie = stolen;
    expect(await session(browser)).toBeNull();
    expect(await browser.fail('/api/auth/logout', {})).toBe('401 UNAUTHORIZED');
  });

  it('expires after 15 idle minutes, or 12 hours at most', async () => {
    const { browser, key } = await createOwner();
    later(14 * MINUTE);
    expect(await session(browser)).not.toBeNull();
    later(16 * MINUTE);
    expect(await session(browser)).toBeNull();

    const busy = new Browser();
    await signIn(busy, key);
    for (let i = 0; i < 71; i++) {
      later(10 * MINUTE);
      expect(await session(busy)).not.toBeNull();
    }
    await stepUp(busy, key); // must not extend the 12 hours
    later(10 * MINUTE);
    expect(await session(busy)).toBeNull();
  });

  it('a step-up replaces the session token', async () => {
    const { browser, key } = await createOwner();
    const old = new Browser();
    old.cookie = browser.cookie;
    await stepUp(browser, key);
    expect(browser.cookie).not.toBe(old.cookie);
    expect(await session(browser)).not.toBeNull();
    expect(await session(old)).toBeNull();
  });

  it('reports a device only when it is new', async () => {
    const { key } = await createOwner();
    const count = async () => (await eventTypes()).filter((t) => t === 'auth.new_device').length;
    const before = await count();
    await signIn(new Browser(), key);
    expect(await count()).toBe(before);
    await signIn(new Browser(), key, 'e'.repeat(43));
    expect(await count()).toBe(before + 1);
  });
});

describe('unlock', () => {
  const base = '/api/auth/unlock';

  it('gives the keys back for the password alone, for an hour', async () => {
    const { browser, key } = await createOwner();
    const unlock = async () => browser.call(`${base}/finish`, await proveOpaque(browser, base));
    expect(await unlock()).toHaveProperty('keys.wrappedVkKek');
    for (let i = 0; i < 5; i++) {
      later(13 * MINUTE);
      await session(browser);
    }
    await expect(unlock()).rejects.toThrow('STEPUP_REQUIRED');
    await stepUp(browser, key);
    expect(await unlock()).toHaveProperty('keys.wrappedVkKek');
  });

  it('refuses a wrong password, and ends the session after 10 tries', async () => {
    const { browser } = await createOwner();
    for (let i = 0; i < 10; i++) {
      const proof = await proveOpaque(browser, base, {}, 'wrong password');
      expect(await browser.fail(`${base}/finish`, proof)).toBe('401 UNAUTHORIZED');
    }
    await expect(proveOpaque(browser, base)).rejects.toThrow('UNAUTHORIZED');
    expect(await session(browser)).toBeNull();
  });

  it('a ticket belongs to one session', async () => {
    const { browser, key } = await createOwner();
    const other = new Browser();
    await signIn(other, key);
    const proof = await proveOpaque(browser, base);
    expect(await other.fail(`${base}/finish`, proof)).toBe('401 UNAUTHORIZED');
  });
});

it('the Recovery Key can be replaced freely until confirmed, then needs a passkey', async () => {
  const { browser, key } = await createOwner();
  const path = '/api/auth/recovery-key';
  later(6 * MINUTE);
  await browser.call(path, recoveryKeys);
  expect((await session(browser))?.recoveryKitConfirmed).toBe(false);
  await browser.call(`${path}/confirm`, {});
  expect((await session(browser))?.recoveryKitConfirmed).toBe(true);
  expect(await browser.fail(path, recoveryKeys)).toBe('403 STEPUP_REQUIRED');
  await stepUp(browser, key);
  await browser.call(path, recoveryKeys);
  expect((await session(browser))?.recoveryKitConfirmed).toBe(false);
});

describe('every route', () => {
  const open = [
    '/api/setup/status',
    '/api/setup/register/start',
    '/api/setup/register/finish',
    '/api/auth/login/start',
    '/api/auth/login/finish',
    '/api/auth/webauthn/auth/verify',
    '/api/auth/webauthn/register/verify',
  ];
  const signedIn = [
    '/api/auth/unlock/start',
    '/api/auth/unlock/finish',
    '/api/auth/webauthn/register/options',
    '/api/auth/stepup/options',
    '/api/auth/stepup',
    '/api/auth/recovery-key',
    '/api/auth/recovery-key/confirm',
    '/api/auth/logout',
  ];

  it.each([...open, ...signedIn])('%s rejects requests from other sites', async (path) => {
    const browser = new Browser();
    const headers: Record<string, string>[] = [
      { Origin: 'https://evil.example' },
      { Origin: '' },
      { 'X-MCV': '' },
    ];
    for (const bad of headers) {
      expect((await browser.request(path, {}, bad)).status).toBe(403);
    }
  });

  it.each(signedIn)('%s needs a session', async (path) => {
    expect(await new Browser().fail(path, {})).toBe('401 UNAUTHORIZED');
  });

  it.each(open)('%s validates its body', async (path) => {
    for (const bad of [{}, { extra: 1 }, [], 'text', { ticket: 1 }]) {
      expect(await new Browser().fail(path, bad)).toBe('400 VALIDATION');
    }
  });

  it('rejects large bodies and malformed OPAQUE messages', async () => {
    const path = '/api/auth/login/start';
    const large = { email: 'x'.repeat(70_000) };
    expect(await new Browser().fail(path, large)).toBe('400 VALIDATION');
    const malformed = { email: EMAIL, startLoginRequest: 'AAAA', turnstileToken: 'x' };
    expect(await new Browser().fail(path, malformed)).toBe('400 VALIDATION');
  });
});

describe('breach check', () => {
  it('forwards only a 5-character prefix', async () => {
    const browser = new Browser();
    const res = await browser.request('/api/tools/pwned/ABCDE');
    expect(await res.text()).toContain(':10');
    const [url, init] = network.mock.lastCall ?? [];
    expect(url).toBe('https://api.pwnedpasswords.com/range/ABCDE');
    expect(init?.headers).toMatchObject({ 'Add-Padding': 'true' });
    expect(await browser.fail('/api/tools/pwned/ABCDEF')).toBe('400 VALIDATION');
  });

  it('closes to strangers once the owner exists', async () => {
    const { browser } = await createOwner();
    expect((await browser.request('/api/tools/pwned/ABCDE')).status).toBe(200);
    expect(await new Browser().fail('/api/tools/pwned/ABCDE')).toBe('401 UNAUTHORIZED');
  });

  it('lets the owner check a whole vault, but not without end', async () => {
    const { browser } = await createOwner();
    for (let i = 0; i < 35; i++) {
      expect((await browser.request('/api/tools/pwned/ABCDE')).status).toBe(200);
    }
    await testEnv.DB.prepare("UPDATE rate_limits SET count = 600 WHERE scope = 'pwned'").run();
    expect(await browser.fail('/api/tools/pwned/ABCDE')).toBe('429 RATE_LIMITED');
  });
});

it('counts an IPv6 /64 as one address', () => {
  expect(ipNetwork('203.0.113.9')).toBe('203.0.113.9');
  expect(ipNetwork('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2');
  expect(ipNetwork('2001:db8::1')).toBe('2001:db8:0:0');
  expect(ipNetwork('::1')).toBe('0:0:0:0');
});
