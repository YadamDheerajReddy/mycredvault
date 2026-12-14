import type { Item } from '@mcv/shared/vault';
import { Secret, TOTP, URI } from 'otpauth';

/** One-time codes of other sites (RFC 6238), worked out on this device. */

/**
 * Turns an otpauth:// address or a bare setup key into an address to store, or returns
 * null. Forgives the spaces and lower case that sites print keys with.
 */
export function parseTotp(text: string): string | null {
  const clean = text.trim();
  try {
    if (/^otpauth:/i.test(clean)) {
      const parsed = URI.parse(clean);
      return parsed instanceof TOTP ? parsed.toString() : null;
    }
    const secret = Secret.fromBase32(clean.replace(/[\s-]/g, '').toUpperCase());
    return secret.bytes.length >= 5 ? new TOTP({ secret }).toString() : null;
  } catch {
    return null;
  }
}

/** A new seed for signing in to MyCredVault itself: 160 random bits (RFC 4226). */
export function loginSeed(email: string): { secret: string; uri: string } {
  const secret = new Secret({ size: 20 });
  const uri = new TOTP({ issuer: 'MyCredVault', label: email, secret }).toString();
  return { secret: secret.base32, uri };
}

export type Code = { code: string; left: number; period: number };

/** null if the stored address cannot be read. */
export function codeAt(uri: string, now: number): Code | null {
  try {
    const totp = URI.parse(uri);
    if (!(totp instanceof TOTP)) return null;
    const { period } = totp;
    const left = period - (Math.floor(now / 1000) % period);
    return { code: totp.generate({ timestamp: now }), left, period };
  } catch {
    return null;
  }
}

/** "482913" as "482 913", as people read it. */
export const grouped = (code: string) =>
  `${code.slice(0, Math.ceil(code.length / 2))} ${code.slice(Math.ceil(code.length / 2))}`;

/** Every one-time code of an item. Most have one. */
export function seedsOf(item: Item): { id: string; uri: string; label: string }[] {
  return [
    ...(item.type === 'login' && item.totp ? [{ id: 'totp', uri: item.totp, label: '' }] : []),
    ...item.customFields
      .filter(({ kind, value }) => kind === 'totp' && value)
      .map(({ id, value, label }) => ({ id, uri: value, label })),
  ];
}
