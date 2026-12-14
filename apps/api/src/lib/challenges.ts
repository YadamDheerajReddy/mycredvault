import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { authChallenges } from '../db/schema.ts';
import { insertEvent } from './audit.ts';
import { expired } from './errors.ts';
import { client, type Ctx } from './http.ts';
import { deleteOldLimits } from './ratelimit.ts';
import { randomToken, sha256 } from './tokens.ts';

type Kind = (typeof authChallenges.$inferSelect)['kind'];

const MAX_ATTEMPTS = 10;
export const TTL = { password: 60_000, passkey: 2 * 60_000, setup: 10 * 60_000 } as const;

/** Stores short-lived server state and returns the random ticket that claims it. */
export async function issue(
  c: Ctx,
  kind: Kind,
  data: { userId: string | null; payload: object; ttl: number },
): Promise<string> {
  const ticket = randomToken();
  await drizzle(c.env.DB)
    .insert(authChallenges)
    .values({
      id: await sha256(ticket),
      kind,
      userId: data.userId,
      payload: JSON.stringify(data.payload),
      ip: client(c).ip,
      expiresAt: Date.now() + data.ttl,
    });
  return ticket;
}

const usable = (id: string, kind: Kind) =>
  and(
    eq(authChallenges.id, id),
    eq(authChallenges.kind, kind),
    isNull(authChallenges.consumedAt),
    gt(authChallenges.expiresAt, Date.now()),
    lt(authChallenges.attempts, MAX_ATTEMPTS),
  );

/** Reads a ticket that may be tried again, and counts the attempt. */
export async function attempt<T>(c: Ctx, kind: Kind, ticket: string) {
  const [row] = await drizzle(c.env.DB)
    .update(authChallenges)
    .set({ attempts: sql`${authChallenges.attempts} + 1` })
    .where(usable(await sha256(ticket), kind))
    .returning();
  if (!row) throw expired();
  return { userId: row.userId, payload: JSON.parse(row.payload) as T };
}

/** Uses up a ticket. Of two requests with the same ticket, only one succeeds. */
export async function consume<T>(c: Ctx, kind: Kind, ticket: string) {
  const [row] = await drizzle(c.env.DB)
    .update(authChallenges)
    .set({ consumedAt: Date.now() })
    .where(usable(await sha256(ticket), kind))
    .returning();
  if (!row) throw expired();
  return { userId: row.userId, payload: JSON.parse(row.payload) as T };
}

/**
 * Deletes expired rows. A password attempt that was started but never finished
 * is most likely a wrong guess, so it goes into the audit log.
 */
export async function cleanUp(DB: D1Database): Promise<void> {
  const db = drizzle(DB);
  const now = Date.now();
  const [stale] = await db.batch([
    db.delete(authChallenges).where(lt(authChallenges.expiresAt, now)).returning(),
    deleteOldLimits(DB, now),
  ]);
  for (const row of stale) {
    if (row.kind === 'opaque_login' && !row.consumedAt) {
      const detail = { stage: 'opaque', reason: 'unfinished' };
      const from = { ip: row.ip, country: null, userAgent: null };
      await insertEvent(DB, 'auth.login.failed', { userId: row.userId, detail }, from);
    }
  }
}
