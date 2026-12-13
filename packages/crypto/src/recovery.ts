import { concat, randomBytes, sha256, utf8 } from './bytes.ts';
import { CryptoError } from './errors.ts';
import { KEY_BYTES } from './kdf.ts';

/**
 * Recovery Key text: 52 characters in 13 groups of 4.
 * 52 x 5 bits = 260 = the 256-bit key plus a 4-bit checksum.
 *
 * Crockford's Base32 alphabet has no I, L, O or U, so characters that people
 * confuse when copying by hand can be corrected instead of rejected.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CHARS = 52;
const GROUP = 4;

export const generateRecoveryKey = (): Uint8Array => randomBytes(KEY_BYTES);

/** Catches 15 of 16 typos. One that slips through still cannot open the vault. */
function checksum(key: Uint8Array): number {
  return (sha256(concat(utf8('mcv/rk-checksum/v1'), key))[0] as number) >> 4;
}

/** The 13 groups, for display and for the "re-type groups 3 and 9" check. */
export function recoveryKeyGroups(key: Uint8Array): string[] {
  if (key.length !== KEY_BYTES) {
    throw new CryptoError('BAD_FORMAT', 'Recovery Key must be 32 bytes.');
  }
  let text = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of key) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      text += ALPHABET.charAt((buffer >> bits) & 31);
    }
    buffer &= (1 << bits) - 1;
  }
  // One key bit is left over; the checksum fills the last character.
  text += ALPHABET.charAt((buffer << 4) | checksum(key));
  return Array.from({ length: CHARS / GROUP }, (_, i) => text.slice(i * GROUP, (i + 1) * GROUP));
}

export const formatRecoveryKey = (key: Uint8Array): string => recoveryKeyGroups(key).join(' ');

/** Ignores case, spaces and dashes, and reads O as 0 and I or L as 1. */
export function parseRecoveryKey(input: string): Uint8Array {
  const text = input
    .toUpperCase()
    .replace(/[\s\-\u2010-\u2015]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (text.length !== CHARS) {
    throw new CryptoError('BAD_FORMAT', 'A Recovery Key has 52 characters.');
  }

  const key = new Uint8Array(KEY_BYTES);
  let offset = 0;
  let buffer = 0;
  let bits = 0;
  for (const char of text) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) {
      throw new CryptoError('BAD_FORMAT', 'The Recovery Key contains an invalid character.');
    }
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      key[offset++] = buffer >> bits;
      buffer &= (1 << bits) - 1;
    }
  }
  if (buffer !== checksum(key)) {
    throw new CryptoError('BAD_CHECKSUM', 'The Recovery Key has a typo. Check it and try again.');
  }
  return key;
}
