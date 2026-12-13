import { sha256, toB64url, utf8, wipe } from './bytes.ts';
import { CryptoError } from './errors.ts';

export const KEY_BYTES = 32;
export const EXPORT_KEY_BYTES = 64;

/** HKDF-SHA-256 with an empty salt. Inputs are always high-entropy keys. */
export async function hkdf(input: Uint8Array, label: string, length: number): Promise<Uint8Array> {
  const copy = new Uint8Array(input); // WebCrypto needs a plain ArrayBuffer
  try {
    const key = await crypto.subtle.importKey('raw', copy, 'HKDF', false, ['deriveBits']);
    const info = new Uint8Array(utf8(label));
    const bits = await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info },
      key,
      length * 8,
    );
    return new Uint8Array(bits);
  } finally {
    wipe(copy);
  }
}

function assertLength(bytes: Uint8Array, expected: number, name: string) {
  if (bytes.length !== expected) {
    throw new CryptoError('BAD_FORMAT', `${name} must be ${expected} bytes.`);
  }
}

/** Master KEK from the OPAQUE export key. */
export async function deriveKek(exportKey: Uint8Array): Promise<Uint8Array> {
  assertLength(exportKey, EXPORT_KEY_BYTES, 'Export key');
  return hkdf(exportKey, 'mcv/kek/v1', KEY_BYTES);
}

export type RecoveryKeys = {
  /** Unwraps the vault key. Never leaves the browser. */
  kek: Uint8Array;
  /** Proves knowledge of the Recovery Key. */
  auth: Uint8Array;
  /** SHA-256(auth), base64url. Stored by the server at sign-up. */
  verifier: string;
};

export async function deriveRecovery(recoveryKey: Uint8Array): Promise<RecoveryKeys> {
  assertLength(recoveryKey, KEY_BYTES, 'Recovery Key');
  const [kek, auth] = await Promise.all([
    hkdf(recoveryKey, 'mcv/rkek/v1', KEY_BYTES),
    hkdf(recoveryKey, 'mcv/rauth/v1', KEY_BYTES),
  ]);
  return { kek, auth, verifier: toB64url(sha256(auth)) };
}
