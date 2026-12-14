import { and, eq, lt, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { loginLocks, rateLimits } from '../db/schema.ts';
import { tooMany } from './errors.ts';
import { client, type Ctx } from './http.ts';
import { sha256 } from './tokens.ts';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const LIMITS = {
  login_ip: { limit: 5, windowMs: MINUTE },
  login_acct: { limit: 10, windowMs: 15 * MINUTE },
  setup_ip: { limit: 20, windowMs: MINUTE },
  unlock: { limit: 10, windowMs: 15 * MINUTE },
  webauthn: { limit: 10, windowMs: 15 * MINUTE },
  totp: { limit: 10, windowMs: 15 * MINUTE },
  recovery: { limit: 5, windowMs: DAY },
  test_alert: { limit: 5, windowMs: 60 * MINUTE },
  vault: { limit: 300, windowMs: MINUTE },
  pwned_ip: { limit: 30, windowMs: MINUTE },
  pwned: { limit: 300, windowMs: MINUTE },
} as const;

/**
 * Counts one attempt and says whether it is over the limit. Sliding window: the
 * previous window counts in proportion to how much of it is still in range.
 */
export async function hit(c: Ctx, scope: keyof typeof LIMITS, subject: string) {
  const { limit, windowMs } = LIMITS[scope];
  const db = drizzle(c.env.DB);
  const now = Date.now();
  const windowStart = now - (now % windowMs);
  const hashed = await sha256(subject);
  const [[current], [previous]] = await db.batch([
    db
      .insert(rateLimits)
      .values({ scope, subject: hashed, windowStart, count: 1 })
      .onConflictDoUpdate({
        target: [rateLimits.scope, rateLimits.subject, rateLimits.windowStart],
        set: { count: sql`${rateLimits.count} + 1` },
      })
      .returning({ count: rateLimits.count }),
    db
      .select({ count: rateLimits.count })
      .from(rateLimits)
      .where(
        and(
          eq(rateLimits.scope, scope),
          eq(rateLimits.subject, hashed),
          eq(rateLimits.windowStart, windowStart - windowMs),
        ),
      ),
  ]);
  const overlap = 1 - (now - windowStart) / windowMs;
  const used = (current?.count ?? 0) + (previous?.count ?? 0) * overlap;
  return { over: used > limit, retryMs: windowStart + windowMs - now };
}

/** Throws RATE_LIMITED when over the limit. */
export async function limit(c: Ctx, scope: keyof typeof LIMITS, subject: string): Promise<void> {
  const { over, retryMs } = await hit(c, scope, subject);
  if (over) throw tooMany(retryMs);
}

export const limitIp = (c: Ctx, scope: 'login_ip' | 'setup_ip' | 'pwned_ip') =>
  limit(c, scope, network(client(c).ip ?? 'unknown'));

/** An IPv6 customer usually controls a whole /64, so count that as one address. */
export function network(ip: string): string {
  return ip.includes(':') ? ipv6Groups(ip).slice(0, 4).join(':') : ip;
}

/** Without the part that points to one household (Doc 04 §5): 24 bits of IPv4, 48 of IPv6. */
export function truncateIp(ip: string): string {
  if (ip.includes(':')) return `${ipv6Groups(ip).slice(0, 3).join(':')}::`;
  return ip.replace(/\d+$/, '0');
}

function ipv6Groups(ip: string): string[] {
  const [head = '', tail] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : 8 - left.length - right.length;
  return [...left, ...Array<string>(Math.max(0, zeros)).fill('0'), ...right];
}

/**
 * Counts a password guess against an email address, known or not, and locks it
 * after too many: 15 minutes, then 30, 60 and at most 120.
 *
 * This happens when a login starts. With OPAQUE the browser learns that a guess
 * was wrong, and an attacker would not report it back to us.
 */
export async function countGuess(c: Ctx, email: string): Promise<{ lockedNow: number } | null> {
  const db = drizzle(c.env.DB);
  const subject = await sha256(email);
  const [lock] = await db.select().from(loginLocks).where(eq(loginLocks.subject, subject));
  const now = Date.now();
  if (lock && lock.lockedUntil > now) throw tooMany(lock.lockedUntil - now, 'LOCKED');

  if (!(await hit(c, 'login_acct', email)).over) return null;

  const strikes = lock && lock.lockedUntil > now - DAY ? lock.strikes + 1 : 1;
  const lockedUntil = now + 15 * MINUTE * 2 ** Math.min(strikes - 1, 3);
  await db.batch([
    db
      .insert(loginLocks)
      .values({ subject, strikes, lockedUntil })
      .onConflictDoUpdate({ target: loginLocks.subject, set: { strikes, lockedUntil } }),
    clearGuesses(db, subject),
  ]);
  return { lockedNow: lockedUntil };
}

const clearGuesses = (db: ReturnType<typeof drizzle>, subject: string) =>
  db
    .delete(rateLimits)
    .where(and(eq(rateLimits.scope, 'login_acct'), eq(rateLimits.subject, subject)));

/** After a correct password. */
export async function resetGuesses(c: Ctx, email: string): Promise<void> {
  const db = drizzle(c.env.DB);
  const subject = await sha256(email);
  await db.batch([
    clearGuesses(db, subject),
    db.delete(loginLocks).where(eq(loginLocks.subject, subject)),
  ]);
}

/** Two days, because a window of a day also looks at the one before. */
export const deleteOldLimits = (db: D1Database, now: number) =>
  drizzle(db)
    .delete(rateLimits)
    .where(lt(rateLimits.windowStart, now - 2 * DAY));
