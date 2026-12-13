import { fromB64url, randomBytes, toB64url, utf8, wipe } from './bytes.ts';
import { assertEnvelope, type Envelope, open, seal } from './envelope.ts';
import { CryptoError } from './errors.ts';
import { decodePayload, encodePayload } from './item.ts';
import { KEY_BYTES } from './kdf.ts';
import { canonicalJson } from './manifest.ts';
import { sodium } from './sodium.ts';

/** Argon2id settings for version 1 (Doc 05 §6.6): 64 MiB, 3 passes. */
const KDF = { alg: 'argon2id13', mem: 64 * 1024 * 1024, ops: 3 } as const;
const SALT_BYTES = 16;

type Header = { format: 'mcv'; v: 1; kdf: typeof KDF & { salt: string } };
type McvFile = Header & { data: Envelope };

// NFKC, so a passphrase typed on another keyboard or OS gives the same key.
function deriveKey(passphrase: string, salt: Uint8Array): Uint8Array {
  const s = sodium();
  const secret = utf8(passphrase.normalize('NFKC'));
  try {
    const { ops, mem } = KDF;
    return s.crypto_pwhash(KEY_BYTES, secret, salt, ops, mem, s.crypto_pwhash_ALG_ARGON2ID13);
  } finally {
    wipe(secret);
  }
}

const headerAad = ({ format, v, kdf }: Header) =>
  `mcv:export:v1|${canonicalJson({ format, v, kdf })}`;

/** Contents of a `.mcv` file. Slow on purpose: run it in a worker. */
export function sealExport(passphrase: string, payload: unknown): string {
  const padded = encodePayload(payload);
  const salt = randomBytes(SALT_BYTES);
  const header: Header = { format: 'mcv', v: 1, kdf: { ...KDF, salt: toB64url(salt) } };
  const key = deriveKey(passphrase, salt);
  try {
    return JSON.stringify({ ...header, data: seal(key, padded, headerAad(header)) });
  } finally {
    wipe(key, padded);
  }
}

export function openExport(passphrase: string, text: string): unknown {
  const file = parseFile(text);
  const key = deriveKey(passphrase, fromB64url(file.kdf.salt));
  try {
    return decodePayload(open(key, file.data, headerAad(file)));
  } finally {
    wipe(key);
  }
}

/**
 * Version 1 allows only the settings above. Trusting the numbers in the file
 * would let a crafted one use up all the memory on the device.
 */
function parseFile(text: string): McvFile {
  let file: Partial<McvFile> | null = null;
  try {
    file = JSON.parse(text) as Partial<McvFile> | null;
  } catch {
    // Handled below: not JSON means not an export.
  }
  if (file?.format !== 'mcv') {
    throw new CryptoError('BAD_FORMAT', 'This is not a MyCredVault export.');
  }
  const { v, kdf, data } = file;
  const supported =
    v === 1 &&
    kdf?.alg === KDF.alg &&
    kdf.mem === KDF.mem &&
    kdf.ops === KDF.ops &&
    typeof kdf.salt === 'string' &&
    fromB64url(kdf.salt).length === SALT_BYTES;
  if (!supported) {
    throw new CryptoError('BAD_FORMAT', 'This export version is not supported.');
  }
  assertEnvelope(data);
  return file as McvFile;
}
