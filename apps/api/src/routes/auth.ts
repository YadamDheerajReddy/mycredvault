import {
  loginFinishBody,
  loginStartBody,
  loginVerifyBody,
  type PasskeyInfo,
  passkeyVerifyBody,
  recoveryKeyBody,
  type SessionInfo,
  stepupBody,
  type UnlockResult,
  unlockStartBody,
} from '@mcv/shared/auth';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { Hono } from 'hono';
import { appState, passkeys, users } from '../db/schema.ts';
import type { AppEnv } from '../env.ts';
import { ready, server } from '../generated/opaque.js';
import { auditEvent } from '../lib/audit.ts';
import { cleanUp, consume, issue, TTL } from '../lib/challenges.ts';
import {
  badCredentials,
  invalid,
  needsStepup,
  setupClosed,
  signedOut,
  tooMany,
} from '../lib/errors.ts';
import { body, type Ctx, ok } from '../lib/http.ts';
import { countGuess, hit, limitIp, resetGuesses } from '../lib/ratelimit.ts';
import {
  createSession,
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

type User = typeof users.$inferSelect;

const sessionInfo = (user: User): SessionInfo => ({
  user: { id: user.id, email: user.email },
  recoveryKitConfirmed: user.recoveryKitConfirmedAt !== null,
});

const unlockResult = (user: User): UnlockResult => ({
  ...sessionInfo(user),
  keys: {
    wrappedVkKek: user.wrappedVkKek,
    wrappedSigningKey: user.wrappedSigningKey,
    signingPublicKey: user.signingPublicKey,
    kdfVersion: user.kdfVersion,
  },
  vaultRevision: user.vaultRevision,
});

async function activeUser(c: Ctx, where: { email: string } | { id: string }) {
  const match = 'id' in where ? eq(users.id, where.id) : eq(users.email, where.email);
  const [user] = await drizzle(c.env.DB)
    .select()
    .from(users)
    .where(and(match, eq(users.status, 'active')));
  return user;
}

/** For an unknown email OPAQUE answers with a fake record that looks the same. */
async function startOpaque(c: Ctx, email: string, record: string | null, request: string) {
  await ready;
  try {
    return server.startLogin({
      serverSetup: c.env.OPAQUE_SERVER_SETUP,
      userIdentifier: email,
      registrationRecord: record,
      startLoginRequest: request,
    });
  } catch {
    throw invalid();
  }
}

async function passwordProved(state: string, request: string | null): Promise<boolean> {
  if (request === null) return false;
  await ready;
  try {
    server.finishLogin({ serverLoginState: state, finishLoginRequest: request });
    return true;
  } catch {
    return false;
  }
}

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
      throw tooMany(guess.lockedNow - Date.now(), 'LOCKED');
    }
    await cleanUp(c);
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
      factors: ['passkey'] as const,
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
    const sessionId = await createSession(c, user.id, deviceId);
    const detail = { method: 'passkey' };
    await auditEvent(c, 'auth.login.success', { userId: user.id, sessionId, detail });
    return ok(c, unlockResult(user));
  })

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
      await createSession(c, userId, deviceId, true);
    } else {
      const session = await loadSession(c);
      if (session?.user.id !== userId) throw signedOut();
      if (!stepupActive(session)) throw needsStepup();
      await db.batch([
        db.insert(passkeys).values(passkey),
        auditEvent(c, 'auth.passkey_added', { ...added, sessionId: session.id }),
      ]);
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
    return ok(c, {});
  })
  .post('/recovery-key/confirm', requireSession, async (c) => {
    await drizzle(c.env.DB)
      .update(users)
      .set({ recoveryKitConfirmedAt: Date.now(), updatedAt: Date.now() })
      .where(eq(users.id, c.get('session').user.id));
    return ok(c, {});
  })

  .post('/logout', requireSession, async (c) => {
    await revokeSession(c, c.get('session'), 'logout');
    return ok(c, {});
  });
