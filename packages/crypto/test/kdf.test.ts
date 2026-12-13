import { hkdfSync } from 'node:crypto';
import { beforeAll, expect, test } from 'vitest';
import { deriveKek, deriveRecovery, hkdf, ready, sha256, toB64url } from '../src/index.ts';
import { testKey, toHex, withCode } from './helpers.ts';

beforeAll(ready);

const nodeHkdf = (key: Uint8Array, label: string) =>
  new Uint8Array(hkdfSync('sha256', key, '', label, 32));

test('HKDF matches RFC 5869 test case 3', async () => {
  expect(toHex(await hkdf(testKey(0x0b, 22), '', 42))).toBe(
    '8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d9d201395faa4b61a96c8',
  );
});

test('the password key uses its TRD label', async () => {
  const exportKey = testKey(7, 64);
  expect(await deriveKek(exportKey)).toEqual(nodeHkdf(exportKey, 'mcv/kek/v1'));
});

test('the recovery keys use their TRD labels and differ', async () => {
  const key = testKey(9);
  const { kek, auth, verifier } = await deriveRecovery(key);
  expect(kek).toEqual(nodeHkdf(key, 'mcv/rkek/v1'));
  expect(auth).toEqual(nodeHkdf(key, 'mcv/rauth/v1'));
  expect(verifier).toBe(toB64url(sha256(auth)));
  expect(kek).not.toEqual(auth);
});

test('rejects keys of the wrong length', async () => {
  await expect(deriveKek(testKey(1, 32))).rejects.toThrow(withCode('BAD_FORMAT'));
  await expect(deriveRecovery(testKey(1, 16))).rejects.toThrow(withCode('BAD_FORMAT'));
});
