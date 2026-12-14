import { and, eq, isNotNull, isNull, lt, notLike, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { auditEvents, files, sessions, users } from './db/schema.ts';
import { cleanUp } from './lib/challenges.ts';
import { truncateIp } from './lib/ratelimit.ts';

const DAY = 24 * 60 * 60_000;
const KEEP_IPS = 90 * DAY;
const KEEP_EVENTS = 365 * DAY;
/** D1 allows 50 queries per run. What is left waits for the next one. */
const IPS_PER_RUN = 20;

/**
 * Runs every hour (Doc 04 §8). Never touches vault items: every change to the vault
 * must be signed by the owner, so the browser empties the trash.
 */
export async function runJobs(DB: D1Database): Promise<void> {
  const db = drizzle(DB);
  const now = Date.now();
  await cleanUp(DB);
  const old = lt(auditEvents.createdAt, now - KEEP_IPS);
  const fullIp = and(
    isNotNull(auditEvents.ip),
    notLike(auditEvents.ip, '%.0'),
    notLike(auditEvents.ip, '%::'),
  );
  const [ips] = await db.batch([
    db
      .selectDistinct({ ip: auditEvents.ip })
      .from(auditEvents)
      .where(and(old, fullIp))
      .limit(IPS_PER_RUN),
    // Until Phase 5, sign-ins that were never finished kept the address in here.
    db
      .update(auditEvents)
      .set({ detail: sql`json_remove(detail, '$.from')` })
      .where(and(old, sql`detail ->> 'from' IS NOT NULL`)),
    db.delete(auditEvents).where(lt(auditEvents.createdAt, now - KEEP_EVENTS)),
    db
      .update(sessions)
      .set({ revokedAt: now, revokeReason: 'expired' })
      .where(and(isNull(sessions.revokedAt), lt(sessions.expiresAt, now))),
    db.delete(sessions).where(lt(sessions.expiresAt, now - KEEP_IPS)), // they hold an IP too
    db.delete(users).where(and(eq(users.status, 'pending'), lt(users.createdAt, now - DAY))),
    // Uploads that never finished.
    db.delete(files).where(and(eq(files.status, 'uploading'), lt(files.createdAt, now - DAY))),
  ]);
  for (const { ip } of ips) {
    if (!ip) continue;
    const truncated = { ip: truncateIp(ip) };
    await db
      .update(auditEvents)
      .set(truncated)
      .where(and(eq(auditEvents.ip, ip), old));
  }
}
