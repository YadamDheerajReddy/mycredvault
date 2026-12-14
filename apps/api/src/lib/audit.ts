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
  'auth.recovery_key_changed': 'critical',
  'session.revoked': 'warn',
  'vault.tamper_detected': 'critical',
} as const;

type Event = {
  /** null for an email without an account. Logged too, so both cases take as long. */
  userId: string | null;
  sessionId?: string;
  /** Never secrets, never vault content. */
  detail?: Record<string, string | number>;
};

/** An insert statement, so callers can run it in the same batch as the change. */
export function auditEvent(c: Ctx, type: keyof typeof SEVERITY, event: Event, now = Date.now()) {
  const { ip, country, userAgent } = client(c);
  return drizzle(c.env.DB)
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
