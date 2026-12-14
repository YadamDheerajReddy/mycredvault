import { decode, encode } from './tokens.ts';

/**
 * Seals the seed of the sign-in authenticator (Doc 04 §3). It is the one secret the
 * Worker has to read. The key is a Worker secret, so the database alone is useless.
 * AES-256-GCM from WebCrypto, because it is built into Workers.
 */
const NONCE_BYTES = 12;

async function cipher(key: string, userId: string, iv: Uint8Array<ArrayBuffer>) {
  const raw = decode(key);
  if (raw.length !== 32) throw new Error('TOTP_SEAL_KEY must be 32 bytes.');
  return {
    key: await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']),
    algorithm: {
      name: 'AES-GCM',
      iv,
      additionalData: new TextEncoder().encode(`mcv:totp:v1|${userId}`),
    },
  };
}

export async function seal(key: string, userId: string, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const { algorithm, key: imported } = await cipher(key, userId, iv);
  const sealed = await crypto.subtle.encrypt(algorithm, imported, new TextEncoder().encode(text));
  return `${encode(iv)}.${encode(new Uint8Array(sealed))}`;
}

export async function unseal(key: string, userId: string, sealed: string): Promise<string> {
  const [iv = '', data = ''] = sealed.split('.');
  const { algorithm, key: imported } = await cipher(key, userId, decode(iv));
  const text = await crypto.subtle.decrypt(algorithm, imported, decode(data));
  return new TextDecoder().decode(text);
}
