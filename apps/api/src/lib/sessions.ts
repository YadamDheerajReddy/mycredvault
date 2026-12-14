import { uuidv7 } from '@mcv/shared';
import { and, eq, gt, isNull, ne } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { devices, sessions, users } from '../db/schema.ts';
import { alert } from './alerts.ts';
import { auditEvent } from './audit.ts';
import { client, type Ctx, deviceLabel } from './http.ts';
import { randomToken, sha256 } from './tokens.ts';

const COOKIE = 'mcv_s'; // sent as __Host-mcv_s
const MINUTE = 60_000;
const IDLE_MS = 15 * MINUTE;
const ABSOLUTE_MS = 12 * 60 * MINUTE;
const STEPUP_MS = 5 * MINUTE;
/** A password alone unlocks the vault for this long after a passkey check. */
const PASSKEY_FRESH_MS = 60 * MINUTE;

export type Session = {
  id: string;
  expiresAt: number;
  stepupUntil: number;
  user: typeof users.$inferSelect;
};

export const stepupActive = (session: Session) => session.stepupUntil > Date.now();
export const passkeyFresh = (session: Session) =>
  session.stepupUntil - STEPUP_MS + PASSKEY_FRESH_MS > Date.now();

const setSessionCookie = (c: Ctx, token: string, expiresAt: number) =>
  setCookie(c, COOKIE, token, {
    prefix: 'host',
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'Strict',
    maxAge: Math.floor((expiresAt - Date.now()) / 1000),
  });

type Origin = {
  deviceId: string;
  /** False for a code: it opens the vault, but sensitive actions still need a passkey. */
  byPasskey: boolean;
  /** The device that created the account is not worth an alert. */
  isFirst?: boolean;
};

/** Call only right after the second factor was checked. */
export async function createSession(
  c: Ctx,
  { id: userId, email }: { id: string; email: string },
  { deviceId, byPasskey, isFirst = false }: Origin,
) {
  const db = drizzle(c.env.DB);
  const now = Date.now();
  const from = client(c);
  const fingerprintHash = await sha256(deviceId);
  const label = deviceLabel(from.userAgent);
  const newDeviceId = uuidv7(now);
  const [device] = await db
    .insert(devices)
    .values({ id: newDeviceId, userId, fingerprintHash, label, firstSeenAt: now, lastSeenAt: now })
    .onConflictDoUpdate({
      target: [devices.userId, devices.fingerprintHash],
      set: { label, lastSeenAt: now },
    })
    .returning();
  if (!device) throw new Error('device upsert returned nothing');

  const id = uuidv7(now);
  const token = randomToken();
  const expiresAt = now + ABSOLUTE_MS;
  await db.insert(sessions).values({
    id,
    userId,
    deviceId: device.id,
    tokenHash: await sha256(token),
    ...from,
    createdAt: now,
    lastActiveAt: now,
    expiresAt,
    stepupUntil: byPasskey ? now + STEPUP_MS : now,
  });
  if (device.id === newDeviceId && !isFirst) {
    const detail = { deviceLabel: label };
    await auditEvent(c, 'auth.new_device', { userId, sessionId: id, detail });
    alert(c, 'auth.new_device', { id: userId, email });
  }
  setSessionCookie(c, token, expiresAt);
  return id;
}

export async function loadSession(c: Ctx): Promise<Session | null> {
  const token = getCookie(c, COOKIE, 'host');
  if (!token) return null;
  const db = drizzle(c.env.DB);
  const now = Date.now();
  const [row] = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        eq(sessions.tokenHash, await sha256(token)),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
        gt(sessions.lastActiveAt, now - IDLE_MS),
        eq(users.status, 'active'),
      ),
    );
  if (!row) return null;
  const { id, expiresAt, stepupUntil, lastActiveAt } = row.session;
  // Once a minute is precise enough and saves database writes.
  if (now - lastActiveAt > MINUTE) {
    await db.update(sessions).set({ lastActiveAt: now }).where(eq(sessions.id, id));
  }
  return { id, expiresAt, stepupUntil, user: row.user };
}

/** After a step-up passkey check: opens the window and replaces the token. */
export async function stepUp(c: Ctx, session: Session): Promise<number> {
  const token = randomToken();
  const now = Date.now();
  const stepupUntil = now + STEPUP_MS;
  await drizzle(c.env.DB)
    .update(sessions)
    .set({ tokenHash: await sha256(token), stepupUntil, lastActiveAt: now })
    .where(eq(sessions.id, session.id));
  setSessionCookie(c, token, session.expiresAt);
  return stepupUntil;
}

/** Ends this session. */
export async function revokeSession(c: Ctx, session: Session, reason: string): Promise<void> {
  const { id: sessionId, user } = session;
  await drizzle(c.env.DB).batch([
    endSessions(c, user.id, reason, eq(sessions.id, sessionId)),
    auditEvent(c, 'session.revoked', { userId: user.id, sessionId, detail: { reason } }),
  ]);
  forgetCookie(c);
}

/** Ends the sessions of a user: all of them, or those that match. A statement to run. */
export const endSessions = (c: Ctx, userId: string, reason: string, which?: SQL) =>
  drizzle(c.env.DB)
    .update(sessions)
    .set({ revokedAt: Date.now(), revokeReason: reason })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt), which))
    .returning({ id: sessions.id });
export const exceptSession = (id: string) => ne(sessions.id, id);

export const forgetCookie = (c: Ctx) =>
  deleteCookie(c, COOKIE, { prefix: 'host', path: '/', secure: true });

/** Sessions that still work. */
export const liveSessions = (userId: string, now = Date.now()) =>
  and(
    eq(sessions.userId, userId),
    isNull(sessions.revokedAt),
    gt(sessions.expiresAt, now),
    gt(sessions.lastActiveAt, now - IDLE_MS),
  );
