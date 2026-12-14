import {
  type AssertionBody,
  type AttestationBody,
  recoveryFinishBody,
  recoveryLostBody,
  recoveryPasswordBody,
  recoveryStartBody,
  type RecoveryStart,
} from '@mcv/shared/auth';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { Hono } from 'hono';
import { passkeys, users } from '../db/schema.ts';
import type { AppEnv } from '../env.ts';
import { alert } from '../lib/alerts.ts';
import { auditEvent } from '../lib/audit.ts';
import { attempt, consume, issue, TTL } from '../lib/challenges.ts';
import { badPasskey, badRecovery, expired, forbidden } from '../lib/errors.ts';
import { removeTotp } from '../lib/factors.ts';
import { body, type Ctx, ok } from '../lib/http.ts';
import { activeUser, registerPassword, type User } from '../lib/password.ts';
import { limit, limitIp, resetGuesses } from '../lib/ratelimit.ts';
import { endSessions } from '../lib/sessions.ts';
import { decode, sameSecret, sha256Bytes } from '../lib/tokens.ts';
import { requireTurnstile } from '../lib/turnstile.ts';
import {
  finishPasskeyCheck,
  finishPasskeyRegistration,
  startPasskeyCheck,
  startPasskeyRegistration,
} from '../lib/webauthn.ts';

/**
 * A new master password for an owner who has the Recovery Key (Doc 05 §6.5). It also
 * takes a passkey. Without one, the owner asks for a reset and comes back after 24
 * hours. Nothing changes until then, and any sign-in with a passkey cancels it.
 */
const DAY = 24 * 60 * 60_000;
const USABLE_FOR = 7 * DAY;

/** When a reset that was asked for becomes usable, or null. */
const resetTime = ({ passkeyResetAt: at }: User) =>
  at !== null && at + USABLE_FOR > Date.now() ? at : null;
const mayReplacePasskeys = (user: User) => {
  const at = resetTime(user);
  return at !== null && at <= Date.now();
};

async function userOf(c: Ctx, recoveryTicket: string): Promise<User> {
  const { userId } = await attempt(c, 'recovery', recoveryTicket);
  const user = userId ? await activeUser(c, { id: userId }) : undefined;
  if (!user) throw expired();
  return user;
}

export const recovery = new Hono<AppEnv>()
  .post('/start', async (c) => {
    await limitIp(c, 'login_ip');
    const { email, recoveryProof, turnstileToken } = await body(c, recoveryStartBody);
    await requireTurnstile(c, turnstileToken);
    await limit(c, 'recovery', email);
    const user = await activeUser(c, { email });
    const given = await sha256Bytes(decode(recoveryProof));
    if (!(await sameSecret(given, user?.recoveryVerifier ?? '')) || !user) {
      const detail = { stage: 'recovery', reason: 'key' };
      await auditEvent(c, 'auth.login.failed', { userId: user?.id ?? null, detail });
      throw badRecovery();
    }
    return ok<RecoveryStart>(c, {
      recoveryTicket: await issue(c, 'recovery', { userId: user.id, payload: {}, ttl: TTL.setup }),
      userId: user.id,
      keys: {
        wrappedVkRecovery: user.wrappedVkRecovery,
        wrappedSigningKey: user.wrappedSigningKey,
        signingPublicKey: user.signingPublicKey,
      },
      passkeyResetAt: resetTime(user),
    });
  })

  .post('/passkeys-lost', async (c) => {
    const { recoveryTicket } = await body(c, recoveryLostBody);
    const user = await userOf(c, recoveryTicket);
    let passkeyResetAt = resetTime(user);
    if (passkeyResetAt === null) {
      passkeyResetAt = Date.now() + DAY;
      const db = drizzle(c.env.DB);
      await db.batch([
        db.update(users).set({ passkeyResetAt }).where(eq(users.id, user.id)),
        auditEvent(c, 'auth.recovery_started', { userId: user.id }),
      ]);
      alert(c, 'auth.recovery_started', user);
    }
    return ok(c, { passkeyResetAt });
  })

  .post('/password', async (c) => {
    const { recoveryTicket, registrationRequest, newPasskey } = await body(c, recoveryPasswordBody);
    const user = await userOf(c, recoveryTicket);
    if (newPasskey && !mayReplacePasskeys(user)) throw forbidden();
    return ok(c, {
      registrationResponse: await registerPassword(c, user.email, registrationRequest),
      // Not the kind of ticket a sign-in uses: that one would stand for the password too.
      passkey: newPasskey
        ? await startPasskeyRegistration(c, user, true)
        : await startPasskeyCheck(c, 'stepup', user.id),
    });
  })

  .post('/finish', async (c) => {
    const { recoveryTicket, passkeyTicket, passkey, ...password } = await body(
      c,
      recoveryFinishBody,
    );
    const user = await userOf(c, recoveryTicket);
    const isNew = 'attestationObject' in passkey.response;
    if (isNew && !mayReplacePasskeys(user)) throw forbidden();
    const created = isNew
      ? await finishPasskeyRegistration(c, passkeyTicket, passkey as AttestationBody)
      : null;
    const owner = created
      ? created.userId
      : await finishPasskeyCheck(c, 'stepup', passkeyTicket, passkey as AssertionBody);
    if (owner !== user.id) throw badPasskey();
    await consume(c, 'recovery', recoveryTicket);

    const now = Date.now();
    const db = drizzle(c.env.DB);
    await db.batch([
      db
        .update(users)
        .set({
          opaqueRecord: password.registrationRecord,
          wrappedVkKek: password.wrappedVkKek,
          passwordChangedAt: now,
          passkeyResetAt: null,
          // This key was typed into a computer, so the next unlock makes a new one.
          recoveryKitConfirmedAt: null,
          updatedAt: now,
        })
        .where(eq(users.id, user.id)),
      endSessions(c, user.id, 'recovery'),
      auditEvent(c, 'auth.recovery_used', { userId: user.id }),
      // Whoever has the lost devices must not get in with them any more.
      ...(created
        ? [
            db.delete(passkeys).where(eq(passkeys.userId, user.id)),
            db.insert(passkeys).values(created),
            ...removeTotp(c, user.id),
          ]
        : []),
    ]);
    await resetGuesses(c, user.email);
    alert(c, 'auth.recovery_used', user);
    return ok(c, {});
  });
