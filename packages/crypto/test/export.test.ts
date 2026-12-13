import { argon2Sync } from 'node:crypto';
import { beforeAll, expect, test } from 'vitest';
import {
  canonicalJson,
  decodePayload,
  type Envelope,
  fromB64url,
  open,
  openExport,
  ready,
  sealExport,
  toB64url,
  utf8,
} from '../src/index.ts';
import { flip, testKey, withCode } from './helpers.ts';

beforeAll(ready);

type File = {
  format: string;
  v: number;
  kdf: { alg: string; mem: number; ops: number; salt: string };
  data: Envelope;
};

const passphrase = 'correct horse battery staple';
const payload = { items: [{ title: 'GitHub', password: 'hunter2' }] };
const sealed = () => JSON.parse(sealExport(passphrase, payload)) as File;

test('round-trips, and a wrong passphrase fails', () => {
  const text = sealExport(passphrase, payload);
  expect(text).not.toMatch(/GitHub|hunter2/);
  expect(openExport(passphrase, text)).toEqual(payload);
  expect(() => openExport('wrong', text)).toThrow(withCode('DECRYPT_FAILED'));
});

test('the same passphrase typed on another system works', () => {
  expect(openExport('café', sealExport('café', payload))).toEqual(payload);
});

test("Node's own Argon2id derives the same key with the specified settings", () => {
  const { data, ...header } = sealed();
  expect(header.kdf).toMatchObject({ mem: 64 * 1024 * 1024, ops: 3 });
  const key = argon2Sync('argon2id', {
    message: passphrase,
    nonce: fromB64url(header.kdf.salt),
    parallelism: 1,
    tagLength: 32,
    memory: 64 * 1024, // KiB
    passes: 3,
  });
  const padded = open(new Uint8Array(key), data, `mcv:export:v1|${canonicalJson(header)}`);
  expect(decodePayload(padded)).toEqual(payload);
});

test('detects a changed salt, nonce or ciphertext', () => {
  const file = sealed();
  const change = (text: string) => toB64url(flip(fromB64url(text), 0));
  const { kdf, data } = file;
  const bad = [
    { ...file, kdf: { ...kdf, salt: change(kdf.salt) } },
    { ...file, data: { ...data, n: change(data.n) } },
    { ...file, data: { ...data, ct: change(data.ct) } },
  ];
  for (const f of bad) {
    expect(() => openExport(passphrase, JSON.stringify(f))).toThrow(withCode('DECRYPT_FAILED'));
  }
});

test('rejects other files and other settings before doing any slow work', () => {
  const file = sealed();
  const { kdf } = file;
  const bad: unknown[] = [
    null,
    5,
    {},
    { ...file, format: 'zip' },
    { ...file, v: 2 },
    { ...file, kdf: undefined },
    { ...file, kdf: { ...kdf, alg: 'md5' } },
    { ...file, kdf: { ...kdf, mem: 2 ** 40 } },
    { ...file, kdf: { ...kdf, ops: 1 } },
    { ...file, kdf: { ...kdf, salt: 1 } },
    { ...file, kdf: { ...kdf, salt: toB64url(testKey(1, 8)) } },
    { ...file, data: undefined },
  ];
  for (const f of bad) {
    expect(() => openExport(passphrase, JSON.stringify(f))).toThrow(withCode('BAD_FORMAT'));
  }
  expect(() => openExport(passphrase, 'not json')).toThrow(withCode('BAD_FORMAT'));
  expect(() => sealExport(passphrase, undefined)).toThrow(withCode('BAD_FORMAT'));
  expect(() => decodePayload(utf8('x'))).toThrow(withCode('BAD_FORMAT'));
});
