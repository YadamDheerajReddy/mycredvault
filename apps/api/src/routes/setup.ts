import { uuidv7 } from '@mcv/shared';
import {
  registerFinishBody,
  registerStartBody,
  setupStatusBody,
  type SessionInfo,
} from '@mcv/shared/auth';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { Hono } from 'hono';
import { appState, users } from '../db/schema.ts';
import type { AppEnv } from '../env.ts';
import { ready, server } from '../generated/opaque.js';
import { consume, issue, TTL } from '../lib/challenges.ts';
import { invalid, setupClosed } from '../lib/errors.ts';
import { body, type Ctx, ok } from '../lib/http.ts';
import { limitIp } from '../lib/ratelimit.ts';
import { sameSecret } from '../lib/tokens.ts';
import { requireTurnstile } from '../lib/turnstile.ts';
import { startPasskeyRegistration } from '../lib/webauthn.ts';

const MIN_TOKEN_LENGTH = 32;

/** The setup token stops working as soon as the owner exists. */
export async function ownerExists(c: Ctx): Promise<boolean> {
  const rows = await drizzle(c.env.DB)
    .select()
    .from(appState)
    .where(eq(appState.key, 'owner_created'));
  return rows.length > 0;
}

async function setupOpen(c: Ctx, token: string): Promise<boolean> {
  const expected = c.env.SETUP_TOKEN;
  if (!expected || expected.length < MIN_TOKEN_LENGTH) return false;
  return (await sameSecret(token, expected)) && !(await ownerExists(c));
}

type Pending = { email: string };

/** First run: creates the one owner account (Doc 05 §2). */
export const setup = new Hono<AppEnv>()
  .post('/status', async (c) => {
    await limitIp(c, 'setup_ip');
    const { setupToken } = await body(c, setupStatusBody);
    return ok(c, { open: await setupOpen(c, setupToken) });
  })

  .post('/register/start', async (c) => {
    await limitIp(c, 'setup_ip');
    const { setupToken, email, registrationRequest, turnstileToken } = await body(
      c,
      registerStartBody,
    );
    if (!(await setupOpen(c, setupToken))) throw setupClosed();
    await requireTurnstile(c, turnstileToken);
    await ready;
    let registrationResponse: string;
    try {
      ({ registrationResponse } = server.createRegistrationResponse({
        serverSetup: c.env.OPAQUE_SERVER_SETUP,
        userIdentifier: email,
        registrationRequest,
      }));
    } catch {
      throw invalid();
    }
    // The browser needs the id now: it is part of what the key envelopes are bound to.
    const userId = uuidv7();
    const payload: Pending = { email };
    const ticket = await issue(c, 'opaque_register', { userId, payload, ttl: TTL.setup });
    return ok(c, { registrationResponse, userId, ticket });
  })

  .post('/register/finish', async (c) => {
    const { ticket, registrationRecord, ...keys } = await body(c, registerFinishBody);
    const { userId, payload } = await consume<Pending>(c, 'opaque_register', ticket);
    if (!userId || (await ownerExists(c))) throw setupClosed();
    const { email } = payload;
    const now = Date.now();
    const db = drizzle(c.env.DB);
    await db.batch([
      // Left over from an abandoned setup. It never had a session, so it holds nothing.
      db.delete(users).where(eq(users.status, 'pending')),
      db.insert(users).values({
        id: userId,
        email,
        status: 'pending',
        opaqueRecord: registrationRecord,
        ...keys,
        passwordChangedAt: now,
        createdAt: now,
        updatedAt: now,
      }),
    ]);
    const info: SessionInfo = { user: { id: userId, email }, recoveryKitConfirmed: false };
    return ok(c, { ...info, passkey: await startPasskeyRegistration(c, { id: userId, email }) });
  });
