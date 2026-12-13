import { expect } from 'vitest';

import { concat } from '../src/index.ts';

export const USER = '01900000-0000-7000-8000-000000000001';
export const ITEM = '01900000-0000-7000-8000-00000000000a';
export const OTHER = '01900000-0000-7000-8000-00000000000b';

export const hex = (text: string) => new Uint8Array(Buffer.from(text, 'hex'));
export const toHex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');

/** A key with fixed bytes. Never use one like this outside tests. */
export const testKey = (fill: number, length = 32) => new Uint8Array(length).fill(fill);

export function flip(bytes: Uint8Array, index: number): Uint8Array {
  const copy = concat(bytes);
  copy[index] = (copy[index] as number) ^ 1;
  return copy;
}

export const withCode = (code: string) => expect.objectContaining({ code }) as Error;
