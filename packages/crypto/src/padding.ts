import { concat, randomBytes } from './bytes.ts';
import { CryptoError } from './errors.ts';

export const BUCKET_BYTES = 512;
const PREFIX_BYTES = 4;

const paddedLength = (length: number) =>
  Math.ceil((PREFIX_BYTES + length) / BUCKET_BYTES) * BUCKET_BYTES;

/** u32_le(length) || data || random bytes up to the next 512-byte boundary. */
export function pad512(data: Uint8Array): Uint8Array {
  const prefix = new Uint8Array(PREFIX_BYTES);
  new DataView(prefix.buffer).setUint32(0, data.length, true);
  const fill = paddedLength(data.length) - PREFIX_BYTES - data.length;
  return concat(prefix, data, randomBytes(fill));
}

export function unpad(padded: Uint8Array): Uint8Array {
  if (padded.length >= PREFIX_BYTES) {
    const view = new DataView(padded.buffer, padded.byteOffset, padded.byteLength);
    const length = view.getUint32(0, true);
    if (paddedLength(length) === padded.length) {
      return padded.slice(PREFIX_BYTES, PREFIX_BYTES + length);
    }
  }
  throw new CryptoError('BAD_FORMAT', 'Invalid padding.');
}
