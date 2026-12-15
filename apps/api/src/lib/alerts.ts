import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { settings } from '../db/schema.ts';
import type { EventType } from './audit.ts';
import { client, type Ctx, deviceLabel, later } from './http.ts';

/** Events worth an email (PRD SEC-4). Never anything about the vault's content. */
const SUBJECTS = {
  'auth.new_device': 'Your vault was opened on a new device',
  'auth.lockout': 'Sign-in is paused after too many wrong passwords',
  'auth.password_changed': 'Your master password was changed',
  'auth.passkey_added': 'A passkey was added',
  'auth.passkey_removed': 'A passkey was removed',
  'auth.totp_enabled': 'Signing in with an authenticator app was turned on',
  'auth.totp_disabled': 'Signing in with an authenticator app was turned off',
  'auth.backup_codes_changed': 'Your backup codes were replaced',
  'auth.recovery_key_changed': 'Your Recovery Key was replaced',
  'auth.recovery_started': 'Someone with your Recovery Key asked to replace your passkeys',
  'auth.recovery_used': 'Your Recovery Key was used to set a new master password',
  'session.panic': 'All devices were signed out',
  'vault.export': 'Your vault was exported',
  'vault.tamper_detected': 'Your vault failed its integrity check',
  test: 'Test: email alerts work',
} as const satisfies Partial<Record<EventType | 'test', string>>;

const ADVICE: Partial<Record<keyof typeof SUBJECTS, string>> = {
  'auth.recovery_started':
    'In 24 hours they can register a new passkey. If this was not you, sign in with one of your ' +
    'passkeys now. That cancels it. Then make a new Recovery Key in the settings.',
  'vault.tamper_detected':
    'The stored copy is not what your devices last signed. Check important passwords first.',
  test: 'You will get an email like this when something important happens to your account.',
};

const time = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});

/** Emails the owner, without making the request wait. Off unless the server has a key. */
export function alert(
  c: Ctx,
  type: keyof typeof SUBJECTS,
  user: { id: string; email: string },
): void {
  if (c.env.RESEND_API_KEY) {
    later(
      c,
      wanted(c, user.id).then((on) => (on ? send(c, type, user.email) : undefined)),
    );
  }
}

/** On unless the owner turned it off. */
export async function wanted(c: Ctx, userId: string): Promise<boolean> {
  const [row] = await drizzle(c.env.DB)
    .select({ value: settings.value })
    .from(settings)
    .where(and(eq(settings.userId, userId), eq(settings.key, 'email_alerts')));
  return row?.value !== false;
}

export async function send(c: Ctx, type: keyof typeof SUBJECTS, email: string): Promise<boolean> {
  const { city, country, userAgent } = client(c);
  const place = [city, country].filter(Boolean).join(', ') || 'unknown';
  const text = [
    `${SUBJECTS[type]}.`,
    ...(ADVICE[type] ? [ADVICE[type]] : []),
    `Time: ${time.format(Date.now())} (IST)\nDevice: ${deviceLabel(userAgent)}\nPlace: ${place}`,
    `If this was not you, open your vault and choose Security, then Sign out everywhere:\n${c.env.APP_ORIGIN}/app/security/sessions`,
  ].join('\n\n');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${c.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      // Resend's shared sender. It can only write to the owner of the Resend account.
      from: 'MyCredVault <onboarding@resend.dev>',
      to: c.env.ALERT_EMAIL ?? email,
      subject: `MyCredVault: ${SUBJECTS[type]}`,
      text,
    }),
  });
  if (!res.ok) console.warn(`Alert email failed with status ${res.status}`);
  return res.ok;
}
