export const decode = (text: string) =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

export const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

/** 256 random bits, base64url. */
export const randomToken = () => encode(crypto.getRandomValues(new Uint8Array(32)));

/**
 * Plain SHA-256. Used for random tokens, which are too long to guess, and to
 * keep raw IPs and emails out of the rate-limit table.
 */
export const sha256 = (text: string) => sha256Bytes(new TextEncoder().encode(text));

export async function sha256Bytes(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return encode(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

/** Compares hashes, so neither the content nor the length leaks through timing. */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const digest = (text: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return crypto.subtle.timingSafeEqual(await digest(a), await digest(b));
}
