import type { Account, ActiveSession, EventPage } from '@mcv/shared/account';
import type { Factor, RecoveryStart } from '@mcv/shared/auth';
import { TOTP } from 'otpauth';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runJobs } from '../src/jobs.ts';
import { truncateIp } from '../src/lib/ratelimit.ts';
import { seal, unseal } from '../src/lib/seal.ts';
import { Authenticator } from './authenticator.ts';
import {
  addPasskey,
  Browser,
  createOwner,
  DEVICE,
  EMAIL,
  network,
  newPassword,
  type Passkey,
  passwordStep,
  type Preauth,
  proveOpaque,
  RECOVERY_PROOF,
  register,
  rows,
  settled,
  signIn,
  stepUp,
  testEnv,
  wipeDatabase,
} from './helpers.ts';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const NEW_PASSWORD = 'a different long password';
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

let browser: Browser;
let key: Authenticator;
let userId: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  await wipeDatabase();
  ({ browser, key, userId } = await createOwner());
});
afterEach(async () => {
  await settled();
  vi.useRealTimers();
});

const live = async (who: Browser) =>
  (await who.call<{ session: object | null }>('/api/auth/session')).session !== null;
const events = async () =>
  (await rows<{ type: string }>('SELECT type FROM audit_events ORDER BY id')).map((e) => e.type);
const account = () => browser.call<Account>('/api/security/account');

describe('authenticator app and backup codes', () => {
  const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
  const code = () => TOTP.generate({ secret });
  const enable = () =>
    browser.call<{ backupCodes: string[] }>('/api/auth/totp/enable', { secret, code: code() });
  const preauth = async (who: Browser) =>
    who.call<Preauth & { factors: Factor[] }>('/api/auth/login/finish', await passwordStep(who));
  const enter = async (who: Browser, how: 'totp' | 'backup', given: string) => {
    const { preauthTicket } = await preauth(who);
    return [`/api/auth/${how}/verify`, { preauthTicket, deviceId: DEVICE, code: given }] as const;
  };

  it('signs in with a code, once per code, and without step-up', async () => {
    await enable();
    const other = new Browser();
    expect((await preauth(other)).factors).toEqual(['passkey', 'totp', 'backup']);
    // The code that turned it on is used up.
    expect(await other.fail(...(await enter(other, 'totp', code())))).toBe('401 UNAUTHORIZED');

    later(30_000);
    const now = code();
    await other.call(...(await enter(other, 'totp', now)));
    expect(await live(other)).toBe(true);
    expect(await other.fail('/api/auth/panic', {})).toBe('403 STEPUP_REQUIRED');
    // Unlocking again works, because a second factor was just checked.
    await other.call('/api/auth/unlock/finish', await proveOpaque(other, '/api/auth/unlock'));
    expect(await new Browser().fail(...(await enter(new Browser(), 'totp', now)))).toBe(
      '401 UNAUTHORIZED',
    );
  });

  it('a backup code works once and forgives how it is typed', async () => {
    const { backupCodes } = await enable();
    expect(new Set(backupCodes).size).toBe(10);
    expect(backupCodes[0]).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/);
    const typed = (backupCodes[0] as string).toLowerCase().replaceAll('-', ' ');

    const other = new Browser();
    await other.call(...(await enter(other, 'backup', typed)));
    expect((await account()).totp).toEqual({ on: true, backupCodesLeft: 9 });
    expect(await other.fail(...(await enter(other, 'backup', typed)))).toBe('401 UNAUTHORIZED');
    // Neither the seed nor the codes are readable in the database.
    const stored = JSON.stringify([
      await rows('SELECT * FROM totp_factors'),
      await rows('SELECT * FROM backup_codes'),
    ]);
    for (const text of [secret, ...backupCodes]) expect(stored).not.toContain(text);
  });

  it('new codes replace the old ones, and turning it off removes everything', async () => {
    expect(await browser.fail('/api/auth/backup-codes', {})).toBe('404 NOT_FOUND');
    const { backupCodes } = await enable();
    const again = await browser.call<{ backupCodes: string[] }>('/api/auth/backup-codes', {});
    expect(again.backupCodes).not.toContain(backupCodes[0]);
    const other = new Browser();
    expect(await other.fail(...(await enter(other, 'backup', backupCodes[0] as string)))).toBe(
      '401 UNAUTHORIZED',
    );

    await browser.call('/api/auth/totp/disable', {});
    expect((await preauth(new Browser())).factors).toEqual(['passkey']);
    const late = new Browser();
    expect(await late.fail(...(await enter(late, 'totp', code())))).toBe('401 UNAUTHORIZED');
  });

  it('refuses a wrong code and stops after 10 tries', async () => {
    const body = { secret, code: code() === '000000' ? '111111' : '000000' };
    for (let i = 0; i < 10; i++) {
      expect(await browser.fail('/api/auth/totp/enable', body)).toBe('400 VALIDATION');
    }
    expect(await browser.fail('/api/auth/totp/enable', body)).toBe('429 RATE_LIMITED');
    expect((await account()).totp).toEqual({ on: false, backupCodesLeft: 0 });
  });

  it('needs step-up, and is hidden without the server secret', async () => {
    browser.env = { ...browser.env };
    delete browser.env.TOTP_SEAL_KEY;
    expect(await browser.fail('/api/auth/totp/enable', { secret, code: code() })).toBe(
      '404 NOT_FOUND',
    );
    expect((await account()).totp).toBeNull();
    later(6 * MINUTE);
    expect(await browser.fail('/api/auth/totp/enable', { secret, code: code() })).toBe(
      '403 STEPUP_REQUIRED',
    );
  });

  it('seals the seed for one user', async () => {
    const sealKey = browser.env.TOTP_SEAL_KEY as string;
    const sealed = await seal(sealKey, 'a', secret);
    expect(await unseal(sealKey, 'a', sealed)).toBe(secret);
    await expect(unseal(sealKey, 'b', sealed)).rejects.toThrow();
    await expect(seal('short', 'a', secret)).rejects.toThrow();
  });
});

describe('changing the master password', () => {
  const change = async (proof: { ticket: string; finishLoginRequest: string | null }) => ({
    ...proof,
    ...(await newPassword(NEW_PASSWORD, async (registrationRequest) => {
      const answer = await browser.call<{ registrationResponse: string }>(
        '/api/auth/password/start',
        { registrationRequest },
      );
      return answer.registrationResponse;
    })),
  });

  it('replaces the password and signs out the other devices', async () => {
    const other = new Browser();
    await signIn(other, key);
    const proof = await proveOpaque(browser, '/api/auth/unlock');
    await browser.call('/api/auth/password/change', await change(proof));
    expect([await live(browser), await live(other)]).toEqual([true, false]);

    expect((await passwordStep(new Browser())).finishLoginRequest).toBeNull();
    const fresh = new Browser();
    await signIn(fresh, key, DEVICE, NEW_PASSWORD);
    expect(await live(fresh)).toBe(true);
    expect(await events()).toContain('auth.password_changed');
  });

  it('needs the old password and step-up', async () => {
    const wrong = await proveOpaque(browser, '/api/auth/unlock', {}, 'wrong password 123');
    expect(await browser.fail('/api/auth/password/change', await change(wrong))).toBe(
      '401 UNAUTHORIZED',
    );
    const proof = await proveOpaque(browser, '/api/auth/unlock');
    const body = await change(proof);
    later(6 * MINUTE);
    expect(await browser.fail('/api/auth/password/change', body)).toBe('403 STEPUP_REQUIRED');
    expect((await passwordStep(new Browser())).finishLoginRequest).not.toBeNull();
  });
});

describe('recovery', () => {
  const start = (email = EMAIL, recoveryProof = RECOVERY_PROOF) =>
    ['/api/auth/recovery/start', { email, recoveryProof, turnstileToken: 'x' }] as const;
  /** Both steps after the Recovery Key was accepted. */
  const finish = async (
    who: Browser,
    recoveryTicket: string,
    prove: (passkey: Passkey) => Promise<object>,
    newPasskey = false,
  ) => {
    let passkey: Passkey | undefined;
    const password = await newPassword(NEW_PASSWORD, async (registrationRequest) => {
      const answer = await who.call<{ registrationResponse: string; passkey: Passkey }>(
        '/api/auth/recovery/password',
        { recoveryTicket, registrationRequest, newPasskey },
      );
      passkey = answer.passkey;
      return answer.registrationResponse;
    });
    const { ticket } = passkey as unknown as Passkey;
    const proof = await prove(passkey as unknown as Passkey);
    return { recoveryTicket, ...password, passkeyTicket: ticket, passkey: proof };
  };

  it('sets a new password with the Recovery Key and a passkey', async () => {
    await browser.call('/api/auth/recovery-key/confirm', {});
    const lost = new Browser();
    const { recoveryTicket, userId: id, keys } = await lost.call<RecoveryStart>(...start());
    expect(id).toBe(userId);
    expect(Object.keys(keys)).toHaveLength(3);
    const body = await finish(lost, recoveryTicket, ({ options }) => key.get(options));
    await lost.call('/api/auth/recovery/finish', body);

    expect(await live(browser)).toBe(false);
    expect(await live(lost)).toBe(false);
    const fresh = new Browser();
    await signIn(fresh, key, DEVICE, NEW_PASSWORD);
    // The used Recovery Key must be replaced.
    expect(await fresh.call('/api/auth/session')).toMatchObject({
      session: { recoveryKitConfirmed: false },
    });
    expect(await events()).toContain('auth.recovery_used');
    expect(await lost.fail('/api/auth/recovery/finish', body)).toBe('401 UNAUTHORIZED');
  });

  it('says the same for an unknown email and a wrong key, 5 times a day', async () => {
    const who = new Browser();
    const wrong = 'x'.repeat(42) + 'A';
    expect(await who.fail(...start('nobody@example.com'))).toBe('401 UNAUTHORIZED');
    for (let i = 0; i < 4; i++) {
      later(MINUTE);
      expect(await who.fail(...start(EMAIL, wrong))).toBe('401 UNAUTHORIZED');
    }
    later(MINUTE);
    await who.call(...start());
    later(MINUTE);
    expect(await who.fail(...start())).toBe('429 RATE_LIMITED');
    later(6 * 60 * MINUTE);
    expect(await who.fail(...start())).toBe('429 RATE_LIMITED');
  });

  it('a new passkey takes 24 hours, and then replaces everything', async () => {
    const lost = new Browser();
    const first = await lost.call<RecoveryStart>(...start());
    expect(first.passkeyResetAt).toBeNull();
    const ask = { recoveryTicket: first.recoveryTicket };
    const create = { ...ask, registrationRequest: 'A'.repeat(43), newPasskey: true };
    expect(await lost.fail('/api/auth/recovery/password', create)).toBe('403 UNAUTHORIZED');
    const { passkeyResetAt } = await lost.call<{ passkeyResetAt: number }>(
      '/api/auth/recovery/passkeys-lost',
      ask,
    );
    expect(passkeyResetAt).toBe(Date.now() + DAY);
    // Asking again does not move the time, and nothing has changed yet.
    expect(await lost.call('/api/auth/recovery/passkeys-lost', ask)).toEqual({ passkeyResetAt });
    expect(await lost.fail('/api/auth/recovery/password', create)).toBe('403 UNAUTHORIZED');
    expect(await live(browser)).toBe(true);

    later(DAY + MINUTE);
    const { recoveryTicket } = await lost.call<RecoveryStart>(...start());
    const added = new Authenticator();
    const body = await finish(lost, recoveryTicket, ({ options }) => added.create(options), true);
    await lost.call('/api/auth/recovery/finish', body);
    expect(await rows('SELECT credential_id AS id FROM passkeys')).toEqual([{ id: added.id }]);
    const fresh = new Browser();
    await signIn(fresh, added, DEVICE, NEW_PASSWORD);
    expect(await live(fresh)).toBe(true);
    await expect(signIn(new Browser(), key, DEVICE, NEW_PASSWORD)).rejects.toThrow('UNAUTHORIZED');
  });

  it('signing in with a passkey cancels the reset, and it runs out after a week', async () => {
    const lost = new Browser();
    const ask = async () => {
      const { recoveryTicket } = await lost.call<RecoveryStart>(...start());
      await lost.call('/api/auth/recovery/passkeys-lost', { recoveryTicket });
    };
    const resetAt = async () => (await lost.call<RecoveryStart>(...start())).passkeyResetAt;
    await ask();
    await signIn(new Browser(), key);
    expect(await resetAt()).toBeNull();
    expect(await events()).toContain('auth.recovery_cancelled');
    await ask();
    later(8 * DAY + MINUTE);
    expect(await resetAt()).toBeNull();
  });
});

describe('passkeys, sessions and Panic Lock', () => {
  it('removes a passkey but never the last one', async () => {
    const second = await addPasskey(
      browser,
      await browser.call<Passkey>('/api/auth/webauthn/register/options', {}),
    );
    const ids = await rows<{ id: string; credential_id: string }>('SELECT * FROM passkeys');
    const path = (of: Authenticator) =>
      `/api/auth/passkeys/${ids.find((row) => row.credential_id === of.id)?.id}`;
    await browser.call(path(key), {}, 'DELETE');
    expect(await browser.fail(path(second), {}, 'DELETE')).toBe('409 CONFLICT');
    expect(await rows('SELECT id FROM passkeys')).toHaveLength(1);
    await expect(signIn(new Browser(), key)).rejects.toThrow('UNAUTHORIZED');
  });

  it('lists devices and signs one out', async () => {
    const other = new Browser();
    later(MINUTE);
    await signIn(other, key, 'e'.repeat(43));
    const list = async () =>
      (await browser.call<{ sessions: ActiveSession[] }>('/api/security/sessions')).sessions;
    const sessions = await list();
    expect(sessions.map(({ current }) => current)).toContain(true);
    expect(sessions).toHaveLength(2);
    expect(sessions[0]?.deviceLabel).toBe('Chrome on Windows');

    const id = sessions.find(({ current }) => !current)?.id;
    await browser.call(`/api/security/sessions/${id}`, undefined, 'DELETE');
    expect([await live(other), await live(browser)]).toEqual([false, true]);
    expect(await list()).toHaveLength(1);
    expect(await browser.fail(`/api/security/sessions/${id}`, undefined, 'DELETE')).toBe(
      '404 NOT_FOUND',
    );
    expect(await other.fail('/api/security/sessions')).toBe('401 UNAUTHORIZED');
  });

  it('Panic Lock signs out every device', async () => {
    const other = new Browser();
    await signIn(other, key);
    expect(await browser.call('/api/auth/panic', {})).toEqual({ revoked: 2 });
    expect([await live(browser), await live(other)]).toEqual([false, false]);
    expect(await events()).toContain('session.panic');
  });

  it('shows the activity in pages', async () => {
    const insert = testEnv.DB.prepare(
      "INSERT INTO audit_events (id, user_id, type, severity, created_at) VALUES (?, ?, 'auth.stepup', 'info', 1)",
    );
    const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
    await testEnv.DB.batch(
      Array.from({ length: 60 }, (_, n) => insert.bind(id(n), n === 0 ? null : userId)),
    );
    const first = await browser.call<EventPage>('/api/security/events');
    expect(first.events).toHaveLength(50);
    expect(first.events[0]?.deviceLabel).toBe('Chrome on Windows');
    const rest = await browser.call<EventPage>(`/api/security/events?cursor=${first.nextCursor}`);
    expect(rest.nextCursor).toBeNull();
    const ids = [...first.events, ...rest.events].map((event) => event.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.at(-1)).toBe(id(1)); // the one that belongs to nobody is not shown
    expect(await browser.fail('/api/security/events?cursor=1')).toBe('400 VALIDATION');
  });

  it('deletes the account with everything in it, and setup opens again', async () => {
    later(6 * MINUTE);
    expect(await browser.fail('/api/auth/account/delete', {})).toBe('403 STEPUP_REQUIRED');
    await stepUp(browser, key);
    await browser.call('/api/auth/account/delete', {});
    for (const table of ['users', 'passkeys', 'sessions', 'devices', 'vault_items', 'files']) {
      expect(await rows(`SELECT * FROM ${table}`)).toEqual([]);
    }
    expect(await live(browser)).toBe(false);
    await register(new Browser(), 'next@example.com');
  });
});

describe('email alerts', () => {
  const mails = () =>
    network.mock.calls
      .filter(([url]) => url.includes('resend'))
      .map(
        ([, init]) =>
          JSON.parse(init?.body as string) as { to: string; subject: string; text: string },
      );
  beforeEach(() => {
    browser.env = { ...browser.env, RESEND_API_KEY: 'test-key' };
    network.mockClear();
  });

  it('writes to the owner about important events, without vault content', async () => {
    const other = new Browser();
    other.env = browser.env;
    await signIn(other, key, 'e'.repeat(43));
    await settled();
    expect(mails()).toHaveLength(1);
    expect(mails()[0]).toMatchObject({ to: EMAIL });
    expect(mails()[0]?.subject).toContain('new device');
    expect(mails()[0]?.text).toContain('Chrome on Windows');
    // The same device again is nothing new.
    await signIn(other, key, 'e'.repeat(43));
    await settled();
    expect(mails()).toHaveLength(1);
  });

  it('can be turned off with step-up only, and can be tested', async () => {
    expect((await account()).emailAlerts).toBe(true);
    const off = { key: 'email_alerts', value: false };
    later(6 * MINUTE);
    expect(await browser.fail('/api/settings', off, 'PUT')).toBe('403 STEPUP_REQUIRED');
    await stepUp(browser, key);
    await browser.call('/api/settings', off, 'PUT');
    expect((await account()).emailAlerts).toBe(false);
    await browser.call('/api/vault/export/log', { format: 'mcv' });
    await settled();
    expect(mails()).toEqual([]);

    await browser.call('/api/settings/test-alert', {});
    expect(mails()).toHaveLength(1);
    network.mockResolvedValueOnce(new Response('{}', { status: 403 }));
    expect(await browser.fail('/api/settings/test-alert', {})).toBe('502 INTERNAL');
    expect((await account()).lastExportAt).toBe(Date.now());
  });

  it('a failed email does not fail the request', async () => {
    network.mockRejectedValueOnce(new Error('offline'));
    await browser.call('/api/auth/panic', {});
    await settled();
  });
});

describe('hourly clean-up', () => {
  it('ends, shortens and deletes what is old', async () => {
    const now = Date.now();
    const event = testEnv.DB.prepare(
      'INSERT INTO audit_events (id, type, severity, ip, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const add = (id: string, ip: string, age: number) =>
      event.bind(id, 'auth.login.failed', 'warn', ip, '{"from":"1.2.3.4"}', now - age);
    await testEnv.DB.batch([
      add('old4', '203.0.113.77', 91 * DAY),
      add('old6', '2001:db8:1:2::3', 91 * DAY),
      add('new', '203.0.113.77', DAY),
      add('gone', '203.0.113.77', 366 * DAY),
    ]);
    await register(new Browser()).catch(() => undefined);
    await runJobs(testEnv.DB);
    const left = await rows<{ id: string }>(
      "SELECT id, ip, detail FROM audit_events WHERE id IN ('old4','old6','new','gone') ORDER BY id",
    );
    expect(left).toEqual([
      { id: 'new', ip: '203.0.113.77', detail: '{"from":"1.2.3.4"}' },
      { id: 'old4', ip: '203.0.113.0', detail: '{}' },
      { id: 'old6', ip: '2001:db8:1::', detail: '{}' },
    ]);
    expect(await live(browser)).toBe(true);

    later(DAY);
    await runJobs(testEnv.DB);
    expect(await rows('SELECT revoke_reason FROM sessions')).toEqual([
      { revoke_reason: 'expired' },
    ]);
    later(91 * DAY);
    await runJobs(testEnv.DB);
    expect(await rows('SELECT id FROM sessions')).toEqual([]);
    expect(await rows('SELECT id FROM users')).toHaveLength(1);
  });

  it('shortens addresses', () => {
    expect(truncateIp('10.20.30.40')).toBe('10.20.30.0');
    expect(truncateIp('2001:db8::1')).toBe('2001:db8:0::');
  });
});
