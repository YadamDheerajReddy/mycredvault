import {
  backupVerifyBody,
  loginFinishBody,
  loginStartBody,
  loginVerifyBody,
  type PasskeyInfo,
  passkeyIdSchema,
  passkeyVerifyBody,
  passwordChangeBody,
  passwordStartBody,
  recoveryKeyBody,
  stepupBody,
  totpEnableBody,
  totpVerifyBody,
  unlockStartBody,
} from '@mcv/shared/auth';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { Hono } from 'hono';
import { appState, passkeys, users } from '../db/schema.ts';
import type { AppEnv } from '../env.ts';
import { alert } from '../lib/alerts.ts';
import { auditEvent } from '../lib/audit.ts';
import { attempt, cleanUp, consume, issue, TTL } from '../lib/challenges.ts';
import {
  ApiFault,
  badCode,
  badCredentials,
  needsStepup,
  notFound,
  setupClosed,
  signedOut,
  tooMany,
} from '../lib/errors.ts';
import {
  enableTotp,
  factorsOf,
  newBackupCodes,
  removeTotp,
  takeBackupCode,
  takeTotp,
} from '../lib/factors.ts';
import { body, type Ctx, ok, valid } from '../lib/http.ts';
import {
  activeUser,
  passwordProved,
  registerPassword,
  sessionInfo,
  startOpaque,
  unlockResult,
  type User,
} from '../lib/password.ts';
import { countGuess, hit, limit, limitIp, resetGuesses } from '../lib/ratelimit.ts';
import {
  createSession,
  endSessions,
  exceptSession,
  forgetCookie,
  loadSession,
  passkeyFresh,
  revokeSession,
  stepUp,
  stepupActive,
} from '../lib/sessions.ts';
import { requireTurnstile } from '../lib/turnstile.ts';
import {
  finishPasskeyCheck,
  finishPasskeyRegistration,
  startPasskeyCheck,
  startPasskeyRegistration,
} from '../lib/webauthn.ts';
import { requireSession, requireStepup } from '../middleware/guards.ts';
import { recovery } from './recovery.ts';

const login = new Hono<AppEnv>()
  .post('/start', async (c) => {
    await limitIp(c, 'login_ip');
    const { email, startLoginRequest, turnstileToken } = await body(c, loginStartBody);
    await requireTurnstile(c, turnstileToken);
    const user = await activeUser(c, { email });
    const guess = await countGuess(c, email);
    if (guess) {
      const detail = { until: guess.lockedNow };
      await auditEvent(c, 'auth.lockout', { userId: user?.id ?? null, detail });
      if (user) alert(c, 'auth.lockout', user);
      throw tooMany(guess.lockedNow - Date.now(), 'LOCKED');
    }
    await cleanUp(c.env.DB);
    const { serverLoginState, loginResponse } = await startOpaque(
      c,
      email,
      user?.opaqueRecord ?? null,
      startLoginRequest,
    );
    const ticket = await issue(c, 'opaque_login', {
      userId: user?.id ?? null,
      payload: { state: serverLoginState },
      ttl: TTL.password,
    });
    return ok(c, { loginResponse, ticket });
  })

  .post('/finish', async (c) => {
    const { ticket, finishLoginRequest } = await body(c, loginFinishBody);
    const { userId, payload } = await consume<{ state: string }>(c, 'opaque_login', ticket);
    const proved = await passwordProved(payload.state, finishLoginRequest);
    const user = await activeUser(c, { id: userId ?? 'unknown' });
    if (!user || !proved) {
      const detail = { stage: 'opaque', reason: 'password' };
      await auditEvent(c, 'auth.login.failed', { userId: user?.id ?? null, detail });
      throw badCredentials();
    }
    await resetGuesses(c, user.email);
    const check = await startPasskeyCheck(c, 'webauthn_auth', user.id);
    return ok(c, {
      preauthTicket: check.ticket,
      webauthnOptions: check.options,
      factors: await factorsOf(c, user.id),
    });
  });

const unlock = new Hono<AppEnv>()
  .use(requireSession)
  .post('/start', async (c) => {
    const session = c.get('session');
    const { startLoginRequest } = await body(c, unlockStartBody);
    if (!passkeyFresh(session)) throw needsStepup();
    if ((await hit(c, 'unlock', session.id)).over) {
      await revokeSession(c, session, 'unlock_attempts');
      throw signedOut();
    }
    const { email, opaqueRecord } = session.user;
    const { serverLoginState, loginResponse } = await startOpaque(
      c,
      email,
      opaqueRecord,
      startLoginRequest,
    );
    const ticket = await issue(c, 'opaque_unlock', {
      userId: session.user.id,
      payload: { state: serverLoginState, sessionId: session.id },
      ttl: TTL.password,
    });
    return ok(c, { loginResponse, ticket });
  })

  .post('/finish', async (c) => {
    const session = c.get('session');
    const { ticket, finishLoginRequest } = await body(c, loginFinishBody);
    const { payload } = await consume<{ state: string; sessionId: string }>(
      c,
      'opaque_unlock',
      ticket,
    );
    const proved = await passwordProved(payload.state, finishLoginRequest);
    if (!proved || payload.sessionId !== session.id) throw badCredentials();
    return ok(c, unlockResult(session.user));
  });

/** The last step of every sign-in, once the second factor was checked. */
async function signIn(c: Ctx, user: User, deviceId: string, method: 'passkey' | 'totp' | 'backup') {
  const byPasskey = method === 'passkey';
  const sessionId = await createSession(c, user, { deviceId, byPasskey });
  const login = { userId: user.id, sessionId };
  await auditEvent(c, 'auth.login.success', { ...login, detail: { method } });
  if (byPasskey && user.passkeyResetAt !== null) {
    // The passkeys are not lost after all, so nobody may replace them.
    const db = drizzle(c.env.DB);
    await db.batch([
      db.update(users).set({ passkeyResetAt: null }).where(eq(users.id, user.id)),
      auditEvent(c, 'auth.recovery_cancelled', login),
    ]);
  }
  return ok(c, unlockResult(user));
}

type CodeBody = { preauthTicket: string; deviceId: string; code: string };

/** Checks a typed code in place of a passkey. The ticket proves the password. */
async function signInWithCode(c: Ctx, given: CodeBody, method: 'totp' | 'backup') {
  const { preauthTicket, deviceId, code } = given;
  const { userId } = await attempt(c, 'webauthn_auth', preauthTicket);
  const user = userId ? await activeUser(c, { id: userId }) : undefined;
  if (!user) throw badCredentials();
  await limit(c, 'totp', user.id);
  if (!(await (method === 'totp' ? takeTotp : takeBackupCode)(c, user.id, code))) {
    const detail = { stage: method, reason: 'code' };
    await auditEvent(c, 'auth.login.failed', { userId: user.id, detail });
    throw badCode();
  }
  await consume(c, 'webauthn_auth', preauthTicket);
  return signIn(c, user, deviceId, method);
}

export const auth = new Hono<AppEnv>()
  .get('/config', (c) => ok(c, { turnstileSiteKey: c.env.TURNSTILE_SITE_KEY }))
  .get('/session', async (c) => {
    const session = await loadSession(c);
    return ok(c, { session: session && sessionInfo(session.user) });
  })
  .route('/login', login)
  .route('/unlock', unlock)

  .post('/webauthn/auth/verify', async (c) => {
    const { preauthTicket, deviceId, assertion } = await body(c, loginVerifyBody);
    const userId = await finishPasskeyCheck(c, 'webauthn_auth', preauthTicket, assertion);
    const user = await activeUser(c, { id: userId });
    if (!user) throw badCredentials();
    return signIn(c, user, deviceId, 'passkey');
  })

  .post('/totp/verify', async (c) => signInWithCode(c, await body(c, totpVerifyBody), 'totp'))
  .post('/backup/verify', async (c) => signInWithCode(c, await body(c, backupVerifyBody), 'backup'))

  .get('/passkeys', requireSession, async (c) => {
    const list: PasskeyInfo[] = await drizzle(c.env.DB)
      .select({
        id: passkeys.id,
        name: passkeys.name,
        synced: passkeys.backedUp,
        createdAt: passkeys.createdAt,
        lastUsedAt: passkeys.lastUsedAt,
      })
      .from(passkeys)
      .where(eq(passkeys.userId, c.get('session').user.id))
      .orderBy(passkeys.createdAt);
    return ok(c, { passkeys: list });
  })
  .delete('/passkeys/:id', requireSession, requireStepup, async (c) => {
    const id = valid(passkeyIdSchema, c.req.param('id'));
    const { id: sessionId, user } = c.get('session');
    // In one statement, so two requests cannot remove the last two.
    const [removed] = await drizzle(c.env.DB)
      .delete(passkeys)
      .where(
        and(
          eq(passkeys.id, id),
          eq(passkeys.userId, user.id),
          sql`(SELECT COUNT(*) FROM passkeys WHERE user_id = ${user.id}) > 1`,
        ),
      )
      .returning({ name: passkeys.name });
    if (!removed) throw new ApiFault('CONFLICT', 409, 'You need at least one passkey.');
    const detail = { name: removed.name };
    await auditEvent(c, 'auth.passkey_removed', { userId: user.id, sessionId, detail });
    alert(c, 'auth.passkey_removed', user);
    return ok(c, {});
  })
  .post('/webauthn/register/options', requireSession, requireStepup, async (c) =>
    ok(c, await startPasskeyRegistration(c, c.get('session').user)),
  )

  // Finishes setup with the first passkey, or adds another one to a live session.
  .post('/webauthn/register/verify', async (c) => {
    const { ticket, deviceId, attestation, ...given } = await body(c, passkeyVerifyBody);
    const passkey = {
      ...(await finishPasskeyRegistration(c, ticket, attestation)),
      ...(given.name && { name: given.name }),
    };
    const { userId, name } = passkey;
    const db = drizzle(c.env.DB);
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user) throw setupClosed();

    const added = { userId, detail: { name } };
    if (user.status === 'pending') {
      // The insert into app_state fails if an owner exists, and then so does the rest.
      await db
        .batch([
          db.insert(appState).values({ key: 'owner_created', value: String(Date.now()) }),
          db.insert(passkeys).values(passkey),
          db
            .update(users)
            .set({ status: 'active', updatedAt: Date.now() })
            .where(eq(users.id, userId)),
          auditEvent(c, 'auth.passkey_added', added),
        ])
        .catch(() => {
          throw setupClosed();
        });
      await createSession(c, user, { deviceId, byPasskey: true, isFirst: true });
    } else {
      const session = await loadSession(c);
      if (session?.user.id !== userId) throw signedOut();
      if (!stepupActive(session)) throw needsStepup();
      await db.batch([
        db.insert(passkeys).values(passkey),
        auditEvent(c, 'auth.passkey_added', { ...added, sessionId: session.id }),
      ]);
      alert(c, 'auth.passkey_added', user);
    }
    return ok(c, { name });
  })

  .post('/stepup/options', requireSession, async (c) => {
    const { ticket, options } = await startPasskeyCheck(c, 'stepup', c.get('session').user.id);
    return ok(c, { ticket, options });
  })
  .post('/stepup', requireSession, async (c) => {
    const session = c.get('session');
    const { ticket, assertion } = await body(c, stepupBody);
    const userId = await finishPasskeyCheck(c, 'stepup', ticket, assertion);
    if (userId !== session.user.id) throw signedOut();
    const stepupUntil = await stepUp(c, session);
    await auditEvent(c, 'auth.stepup', { userId, sessionId: session.id });
    return ok(c, { stepupUntil });
  })

  // Replaces the Recovery Key. Until the first one is confirmed, a session is enough.
  .post('/recovery-key', requireSession, async (c) => {
    const session = c.get('session');
    const keys = await body(c, recoveryKeyBody);
    const { id, recoveryKitConfirmedAt } = session.user;
    if (recoveryKitConfirmedAt !== null && !stepupActive(session)) throw needsStepup();
    const db = drizzle(c.env.DB);
    await db.batch([
      db
        .update(users)
        .set({ ...keys, recoveryKitConfirmedAt: null, updatedAt: Date.now() })
        .where(eq(users.id, id)),
      auditEvent(c, 'auth.recovery_key_changed', { userId: id, sessionId: session.id }),
    ]);
    if (recoveryKitConfirmedAt !== null) alert(c, 'auth.recovery_key_changed', session.user);
    return ok(c, {});
  })
  .post('/recovery-key/confirm', requireSession, async (c) => {
    await drizzle(c.env.DB)
      .update(users)
      .set({ recoveryKitConfirmedAt: Date.now(), updatedAt: Date.now() })
      .where(eq(users.id, c.get('session').user.id));
    return ok(c, {});
  })

  .route('/recovery', recovery)

  .post('/totp/enable', requireSession, requireStepup, async (c) => {
    const { id: sessionId, user } = c.get('session');
    const given = await body(c, totpEnableBody);
    if (!c.env.TOTP_SEAL_KEY) throw notFound('Authenticator codes are not set up on this server.');
    await limit(c, 'totp', user.id);
    const enabled = await enableTotp(c, c.env.TOTP_SEAL_KEY, user.id, given);
    // Not 401: the browser would think the session has ended.
    if (!enabled) {
      throw new ApiFault('VALIDATION', 400, "That code doesn't match. Check your phone's clock.");
    }
    await drizzle(c.env.DB).batch([
      ...enabled.statements,
      auditEvent(c, 'auth.totp_enabled', { userId: user.id, sessionId }),
    ]);
    alert(c, 'auth.totp_enabled', user);
    return ok(c, { backupCodes: enabled.codes });
  })
  .post('/totp/disable', requireSession, requireStepup, async (c) => {
    const { id: sessionId, user } = c.get('session');
    await drizzle(c.env.DB).batch([
      ...removeTotp(c, user.id),
      auditEvent(c, 'auth.totp_disabled', { userId: user.id, sessionId }),
    ]);
    alert(c, 'auth.totp_disabled', user);
    return ok(c, {});
  })
  .post('/backup-codes', requireSession, requireStepup, async (c) => {
    const { id: sessionId, user } = c.get('session');
    if (!(await factorsOf(c, user.id)).includes('totp')) {
      throw notFound('Turn on the authenticator app first.');
    }
    const { codes, statements } = await newBackupCodes(c, user.id);
    await drizzle(c.env.DB).batch([
      ...statements,
      auditEvent(c, 'auth.backup_codes_changed', { userId: user.id, sessionId }),
    ]);
    alert(c, 'auth.backup_codes_changed', user);
    return ok(c, { backupCodes: codes });
  })

  // New master password: proves the old one with a ticket from /unlock/start, then
  // replaces the OPAQUE record and the wrapped vault key. No item is encrypted again.
  .post('/password/start', requireSession, requireStepup, async (c) => {
    const { registrationRequest } = await body(c, passwordStartBody);
    const { email } = c.get('session').user;
    return ok(c, { registrationResponse: await registerPassword(c, email, registrationRequest) });
  })
  .post('/password/change', requireSession, requireStepup, async (c) => {
    const { id: sessionId, user } = c.get('session');
    const given = await body(c, passwordChangeBody);
    const { payload } = await consume<{ state: string; sessionId: string }>(
      c,
      'opaque_unlock',
      given.ticket,
    );
    const proved = await passwordProved(payload.state, given.finishLoginRequest);
    if (!proved || payload.sessionId !== sessionId) throw badCredentials();
    const now = Date.now();
    const db = drizzle(c.env.DB);
    await db.batch([
      db
        .update(users)
        .set({
          opaqueRecord: given.registrationRecord,
          wrappedVkKek: given.wrappedVkKek,
          passwordChangedAt: now,
          updatedAt: now,
        })
        .where(eq(users.id, user.id)),
      endSessions(c, user.id, 'password_changed', exceptSession(sessionId)),
      auditEvent(c, 'auth.password_changed', { userId: user.id, sessionId }),
    ]);
    alert(c, 'auth.password_changed', user);
    return ok(c, {});
  })

  // Panic Lock: ends every session, this one too.
  .post('/panic', requireSession, requireStepup, async (c) => {
    const { id: sessionId, user } = c.get('session');
    const ended = await endSessions(c, user.id, 'panic');
    const detail = { count: ended.length };
    await auditEvent(c, 'session.panic', { userId: user.id, sessionId, detail });
    alert(c, 'session.panic', user);
    forgetCookie(c);
    return ok(c, { revoked: ended.length });
  })

  // Deletes the owner with everything that belongs to them. Setup opens again, for
  // whoever has the setup token.
  .post('/account/delete', requireSession, requireStepup, async (c) => {
    const db = drizzle(c.env.DB);
    await db.batch([
      db.delete(users).where(eq(users.id, c.get('session').user.id)),
      db.delete(appState).where(eq(appState.key, 'owner_created')),
    ]);
    forgetCookie(c);
    return ok(c, {});
  })

  .post('/logout', requireSession, async (c) => {
    await revokeSession(c, c.get('session'), 'logout');
    return ok(c, {});
  });
