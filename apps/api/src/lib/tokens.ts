const encode = (bytes: Uint8Array) =>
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
export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return encode(new Uint8Array(digest));
}

/** Compares hashes, so neither the content nor the length leaks through timing. */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const digest = (text: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return crypto.subtle.timingSafeEqual(await digest(a), await digest(b));
}
