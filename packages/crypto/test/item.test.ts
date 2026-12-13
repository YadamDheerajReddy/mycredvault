import { beforeAll, expect, test } from 'vitest';
import {
  decryptItem,
  encryptItem,
  hashEnvelope,
  parseEnvelope,
  ready,
  fromB64url,
} from '../src/index.ts';
import { ITEM, OTHER, testKey, USER, withCode } from './helpers.ts';

beforeAll(ready);

const vk = testKey(3);
const payload = { v: 1, type: 'login', title: 'GitHub', password: 'hunter2 🔑' };
const encrypt = () => encryptItem(vk, USER, { id: ITEM, revision: 1, payload });

test('round-trips and reports the size and hash the server checks', () => {
  const item = encrypt();
  expect(decryptItem(vk, USER, item)).toEqual(payload);
  expect(item.envelopeHash).toBe(hashEnvelope(item.envelope));
  expect(item.envelopeSize).toBe(528);
  expect(fromB64url(parseEnvelope(item.envelope).ct).length).toBe(item.envelopeSize);
  expect(JSON.stringify(item)).not.toMatch(/GitHub|hunter2|login/);
});

test('an update keeps the item key', () => {
  const first = encrypt();
  const next = { id: ITEM, revision: 2, payload: { v: 2 }, wrappedKey: first.wrappedKey };
  const second = encryptItem(vk, USER, next);
  expect(second.wrappedKey).toBe(first.wrappedKey);
  expect(decryptItem(vk, USER, second)).toEqual({ v: 2 });
});

test('an item cannot pass as another item, revision or user', () => {
  const item = encrypt();
  const other = encryptItem(vk, USER, { id: OTHER, revision: 1, payload });
  const attempts = [
    () => decryptItem(vk, USER, { ...item, id: OTHER }),
    () => decryptItem(vk, USER, { ...item, revision: 2 }),
    () => decryptItem(vk, OTHER, item),
    () => decryptItem(testKey(4), USER, item),
    () => decryptItem(vk, USER, { ...item, wrappedKey: other.wrappedKey }),
    () => decryptItem(vk, USER, { ...item, envelope: other.envelope }),
  ];
  for (const attempt of attempts) expect(attempt).toThrow(withCode('DECRYPT_FAILED'));
});

test('rejects bad IDs, revisions and payloads', () => {
  const attempts = [
    { id: `${ITEM}|1`, revision: 1, payload },
    { id: ITEM.toUpperCase(), revision: 1, payload },
    { id: ITEM, revision: 0, payload },
    { id: ITEM, revision: 1.5, payload },
    { id: ITEM, revision: 1, payload: undefined },
  ];
  for (const item of attempts) {
    expect(() => encryptItem(vk, USER, item)).toThrow(withCode('BAD_FORMAT'));
  }
});
