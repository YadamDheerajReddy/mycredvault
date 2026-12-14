import { uuidv7 } from '@mcv/shared';
import { drizzle } from 'drizzle-orm/d1';
import { auditEvents } from '../db/schema.ts';
import { client, type Ctx } from './http.ts';

const SEVERITY = {
  'auth.login.success': 'info',
  'auth.login.failed': 'warn',
  'auth.lockout': 'critical',
  'auth.new_device': 'warn',
  'auth.stepup': 'info',
  'auth.passkey_added': 'warn',
  'auth.passkey_removed': 'warn',
  'auth.totp_enabled': 'warn',
  'auth.totp_disabled': 'warn',
  'auth.backup_codes_changed': 'warn',
  'auth.password_changed': 'critical',
  'auth.recovery_key_changed': 'critical',
  'auth.recovery_started': 'critical',
  'auth.recovery_cancelled': 'warn',
  'auth.recovery_used': 'critical',
  'session.revoked': 'warn',
  'session.panic': 'critical',
  'vault.export': 'warn',
  'vault.import': 'info',
  'vault.tamper_detected': 'critical',
  'settings.changed': 'info',
} as const;
export type EventType = keyof typeof SEVERITY;

type Event = {
  /** null for an email without an account. Logged too, so both cases take as long. */
  userId: string | null;
  sessionId?: string;
  /** Never secrets, never vault content. */
  detail?: Record<string, string | number>;
};
type Source = Pick<ReturnType<typeof client>, 'ip' | 'country' | 'userAgent'>;

/** An insert statement, so callers can run it in the same batch as the change. */
export const auditEvent = (c: Ctx, type: EventType, event: Event) =>
  insertEvent(c.env.DB, type, event, client(c));

export function insertEvent(db: D1Database, type: EventType, event: Event, from: Source) {
  const now = Date.now();
  const { ip, country, userAgent } = from;
  return drizzle(db)
    .insert(auditEvents)
    .values({
      id: uuidv7(now),
      type,
      severity: SEVERITY[type],
      ...event,
      ip,
      country,
      userAgent,
      createdAt: now,
    });
}
