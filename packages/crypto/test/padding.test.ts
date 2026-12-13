import { beforeAll, expect, test } from 'vitest';
import { pad512, ready, unpad } from '../src/index.ts';
import { hex, testKey, withCode } from './helpers.ts';

beforeAll(ready);

test.each([0, 1, 507, 508, 509, 1020, 1021, 5000])('%i bytes round-trip', (length) => {
  const padded = pad512(testKey(5, length));
  expect(padded.length % 512).toBe(0);
  expect(unpad(padded)).toEqual(testKey(5, length));
});

test('hides the length within a bucket', () => {
  const sizes = Array.from({ length: 509 }, (_, n) => pad512(testKey(1, n)).length);
  expect(new Set(sizes)).toEqual(new Set([512]));
  expect(pad512(testKey(1, 509)).length).toBe(1024);
});

test('follows the layout: u32 little-endian length, data, random fill', () => {
  const a = pad512(hex('aabb'));
  expect(a.slice(0, 6)).toEqual(hex('02000000aabb'));
  expect(a.slice(6)).not.toEqual(pad512(hex('aabb')).slice(6));
});

test('rejects padding that does not add up', () => {
  const tooLong = pad512(hex('aa'));
  tooLong[1] = 2; // claims 513 bytes
  const wrongBucket = new Uint8Array(1024); // claims 0 bytes, which fits in 512
  for (const bad of [new Uint8Array(0), new Uint8Array(3), tooLong, wrongBucket]) {
    expect(() => unpad(bad)).toThrow(withCode('BAD_FORMAT'));
  }
});
