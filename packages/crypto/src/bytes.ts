import { CryptoError } from './errors.ts';
import { sodium } from './sodium.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export const utf8 = (text: string): Uint8Array => encoder.encode(text);

export function fromUtf8(bytes: Uint8Array): string {
  try {
    return decoder.decode(bytes);
  } catch {
    throw new CryptoError('BAD_FORMAT', 'Invalid UTF-8.');
  }
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function toB64url(bytes: Uint8Array): string {
  const s = sodium();
  return s.to_base64(bytes, s.base64_variants.URLSAFE_NO_PADDING);
}

/** Strict: rejects padding, whitespace and non-canonical trailing bits. */
export function fromB64url(text: string): Uint8Array {
  const s = sodium();
  try {
    return s.from_base64(text, s.base64_variants.URLSAFE_NO_PADDING);
  } catch {
    throw new CryptoError('BAD_FORMAT', 'Invalid base64url.');
  }
}

/** Constant-time for inputs of equal length. */
export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && sodium().memcmp(a, b);
}

/**
 * Up to 65,536 bytes. libsodium's JS build reads this same source, but 4 bytes
 * per call, which made encrypting an item about ten times slower.
 */
export function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function sha256(data: Uint8Array): Uint8Array {
  return sodium().crypto_hash_sha256(data);
}

/** Best effort: the JS engine may have made copies we cannot reach (TRD §3.5). */
export function wipe(...buffers: Uint8Array[]): void {
  for (const buffer of buffers) sodium().memzero(buffer);
}
