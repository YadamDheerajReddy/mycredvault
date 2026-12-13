import { fromB64url, randomBytes, sha256, toB64url, utf8 } from './bytes.ts';
import { CryptoError } from './errors.ts';
import { KEY_BYTES } from './kdf.ts';
import { sodium } from './sodium.ts';

/** XChaCha20-Poly1305 envelope (TRD §3.3). */
export type Envelope = { v: 1; alg: 'xc20p'; n: string; ct: string };

const NONCE_BYTES = 24;
export const TAG_BYTES = 16;

function assertKey(key: Uint8Array) {
  if (key.length !== KEY_BYTES) throw new CryptoError('BAD_FORMAT', 'Key must be 32 bytes.');
}

export function seal(key: Uint8Array, plaintext: Uint8Array, aad: string | Uint8Array): Envelope {
  assertKey(key);
  const nonce = randomBytes(NONCE_BYTES);
  const ct = sodium().crypto_aead_xchacha20poly1305_ietf_encrypt(plaintext, aad, null, nonce, key);
  return { v: 1, alg: 'xc20p', n: toB64url(nonce), ct: toB64url(ct) };
}

export function open(key: Uint8Array, envelope: Envelope, aad: string | Uint8Array): Uint8Array {
  assertKey(key);
  assertEnvelope(envelope);
  const nonce = fromB64url(envelope.n);
  const ct = fromB64url(envelope.ct);
  if (nonce.length !== NONCE_BYTES || ct.length < TAG_BYTES) {
    throw new CryptoError('BAD_FORMAT', 'Invalid envelope.');
  }
  try {
    return sodium().crypto_aead_xchacha20poly1305_ietf_decrypt(null, ct, aad, nonce, key);
  } catch {
    throw new CryptoError('DECRYPT_FAILED', 'Could not decrypt.');
  }
}

export function assertEnvelope(value: unknown): asserts value is Envelope {
  const e = value as Partial<Envelope> | null;
  const valid =
    typeof e === 'object' &&
    e !== null &&
    Object.keys(e).length === 4 &&
    e.v === 1 &&
    e.alg === 'xc20p' &&
    typeof e.n === 'string' &&
    typeof e.ct === 'string';
  if (!valid) throw new CryptoError('BAD_FORMAT', 'Unsupported envelope.');
}

/** The exact text that is stored, sent and hashed. Field order is fixed. */
export function serializeEnvelope({ v, alg, n, ct }: Envelope): string {
  return JSON.stringify({ v, alg, n, ct });
}

export function parseEnvelope(text: string): Envelope {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new CryptoError('BAD_FORMAT', 'Unsupported envelope.');
  }
  assertEnvelope(value);
  return value;
}

/** SHA-256 of the serialized envelope, base64url. The server recomputes it. */
export const hashEnvelope = (serialized: string): string => toB64url(sha256(utf8(serialized)));
