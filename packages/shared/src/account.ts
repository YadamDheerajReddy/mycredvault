import * as z from 'zod';

/** Sessions, activity and settings: /api/security and /api/settings (Doc 04 §7.4). */

export const sessionId = z.uuid();
export const eventsQuery = z.strictObject({ cursor: z.uuid().optional() });

/** Plain settings. Everything that says something about the vault is in `_prefs` instead. */
export const settingBody = z.strictObject({ key: z.literal('email_alerts'), value: z.boolean() });

export type ActiveSession = {
  id: string;
  deviceLabel: string;
  country: string | null;
  city: string | null;
  createdAt: number;
  lastActiveAt: number;
  current: boolean;
};

export type AuditEvent = {
  id: string;
  type: string;
  severity: 'info' | 'warn' | 'critical';
  ip: string | null;
  country: string | null;
  deviceLabel: string;
  detail: Record<string, string | number> | null;
  createdAt: number;
};
export type EventPage = { events: AuditEvent[]; nextCursor: string | null };

export type Account = {
  /** null if this server has no TOTP_SEAL_KEY. */
  totp: { on: boolean; backupCodesLeft: number } | null;
  /** null if this server has no RESEND_API_KEY. */
  emailAlerts: boolean | null;
  recoveryKitConfirmedAt: number | null;
  passwordChangedAt: number;
  lastExportAt: number | null;
};
