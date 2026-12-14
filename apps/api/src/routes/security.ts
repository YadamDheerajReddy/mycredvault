import {
  type Account,
  type ActiveSession,
  type EventPage,
  eventsQuery,
  sessionId,
  settingBody,
} from '@mcv/shared/account';
import { and, desc, eq, lt } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { Hono } from 'hono';
import { auditEvents, devices, sessions, settings as settingsTable } from '../db/schema.ts';
import type { AppEnv } from '../env.ts';
import { send, wanted } from '../lib/alerts.ts';
import { auditEvent } from '../lib/audit.ts';
import { ApiFault, needsStepup, notFound } from '../lib/errors.ts';
import { totpStatus } from '../lib/factors.ts';
import { body, deviceLabel, ok, valid } from '../lib/http.ts';
import { limit } from '../lib/ratelimit.ts';
import { endSessions, liveSessions, revokeSession, stepupActive } from '../lib/sessions.ts';
import { limitSession, requireSession, requireStepup } from '../middleware/guards.ts';

const EVENTS_PER_PAGE = 50;

/** Devices, the activity log and the state of the account. */
export const security = new Hono<AppEnv>()
  .use(requireSession, limitSession)

  .get('/sessions', async (c) => {
    const { id: current, user } = c.get('session');
    const list = await drizzle(c.env.DB)
      .select({
        id: sessions.id,
        deviceLabel: devices.label,
        country: sessions.country,
        city: sessions.city,
        createdAt: sessions.createdAt,
        lastActiveAt: sessions.lastActiveAt,
      })
      .from(sessions)
      .leftJoin(devices, eq(devices.id, sessions.deviceId))
      .where(liveSessions(user.id))
      .orderBy(desc(sessions.lastActiveAt));
    return ok<{ sessions: ActiveSession[] }>(c, {
      sessions: list.map((each) => ({
        ...each,
        deviceLabel: each.deviceLabel ?? 'Unknown device',
        current: each.id === current,
      })),
    });
  })
  .delete('/sessions/:id', async (c) => {
    const id = valid(sessionId, c.req.param('id'));
    const session = c.get('session');
    const userId = session.user.id;
    if (id === session.id) await revokeSession(c, session, 'logout');
    else {
      const ended = await endSessions(c, userId, 'remote', eq(sessions.id, id));
      if (ended.length === 0) throw notFound('That device is already signed out.');
      const detail = { reason: 'remote' };
      await auditEvent(c, 'session.revoked', { userId, sessionId: id, detail });
    }
    return ok(c, {});
  })

  .get('/events', async (c) => {
    const { cursor } = valid(eventsQuery, c.req.query());
    const mine = eq(auditEvents.userId, c.get('session').user.id);
    const rows = await drizzle(c.env.DB)
      .select()
      .from(auditEvents)
      // The ids start with the time, so they are in order and one can mark the page.
      .where(cursor ? and(mine, lt(auditEvents.id, cursor)) : mine)
      .orderBy(desc(auditEvents.id))
      .limit(EVENTS_PER_PAGE);
    return ok<EventPage>(c, {
      events: rows.map(({ id, type, severity, ip, country, userAgent, detail, createdAt }) => ({
        id,
        type,
        severity,
        ip,
        country,
        deviceLabel: userAgent ? deviceLabel(userAgent) : '',
        detail: detail as Record<string, string | number> | null,
        createdAt,
      })),
      nextCursor: rows.length === EVENTS_PER_PAGE ? (rows.at(-1)?.id ?? null) : null,
    });
  })

  .get('/account', async (c) => {
    const { user } = c.get('session');
    const [exported] = await drizzle(c.env.DB)
      .select({ at: auditEvents.createdAt })
      .from(auditEvents)
      .where(and(eq(auditEvents.userId, user.id), eq(auditEvents.type, 'vault.export')))
      .orderBy(desc(auditEvents.id))
      .limit(1);
    return ok<Account>(c, {
      totp: await totpStatus(c, user.id),
      emailAlerts: c.env.RESEND_API_KEY ? await wanted(c, user.id) : null,
      recoveryKitConfirmedAt: user.recoveryKitConfirmedAt,
      passwordChangedAt: user.passwordChangedAt,
      lastExportAt: exported?.at ?? null,
    });
  });

export const settings = new Hono<AppEnv>()
  .use(requireSession, limitSession)
  .put('/', async (c) => {
    const session = c.get('session');
    const { key, value } = await body(c, settingBody);
    // Otherwise a stolen session could silence the alarm first.
    if (!value && !stepupActive(session)) throw needsStepup();
    const userId = session.user.id;
    const row = { value, updatedAt: Date.now() };
    const detail = { key, value: value ? 'on' : 'off' };
    const db = drizzle(c.env.DB);
    await db.batch([
      db
        .insert(settingsTable)
        .values({ userId, key, ...row })
        .onConflictDoUpdate({ target: [settingsTable.userId, settingsTable.key], set: row }),
      auditEvent(c, 'settings.changed', { userId, sessionId: session.id, detail }),
    ]);
    return ok(c, {});
  })
  .post('/test-alert', requireStepup, async (c) => {
    const { user } = c.get('session');
    if (!c.env.RESEND_API_KEY) throw notFound('Email alerts are not set up on this server.');
    await limit(c, 'test_alert', user.id);
    if (!(await send(c, 'test', user.email).catch(() => false))) {
      throw new ApiFault('INTERNAL', 502, 'The email service refused. Check the key and address.');
    }
    return ok(c, {});
  });
