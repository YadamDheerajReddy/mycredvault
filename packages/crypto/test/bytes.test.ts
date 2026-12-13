import { expect, test } from 'vitest';
import { sodium } from '../src/sodium.ts';
import {
  concat,
  equalBytes,
  fromB64url,
  fromUtf8,
  randomBytes,
  ready,
  sha256,
  toB64url,
  utf8,
  wipe,
} from '../src/index.ts';
import { hex, toHex, withCode } from './helpers.ts';

test('refuses to run before libsodium has loaded, then loads it once', async () => {
  expect(() => sodium()).toThrow('ready()');
  expect(ready()).toBe(ready());
  await ready();
  expect(toHex(sha256(utf8('abc')))).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});

test('base64url round-trips and matches Node', () => {
  for (let length = 0; length < 70; length++) {
    const bytes = randomBytes(length);
    const text = toB64url(bytes);
    expect(text).toBe(Buffer.from(bytes).toString('base64url'));
    expect(fromB64url(text)).toEqual(bytes);
  }
});

test.each(['AB', 'A', 'AA==', 'A A', 'A+', 'A/', 'AA\n'])('rejects base64url %j', (text) => {
  expect(() => fromB64url(text)).toThrow(withCode('BAD_FORMAT'));
});

test('text round-trips and invalid UTF-8 is rejected', () => {
  const text = '﻿pässwörd 🔑 తెలుగు';
  expect(fromUtf8(utf8(text))).toBe(text);
  expect(() => fromUtf8(hex('ff'))).toThrow(withCode('BAD_FORMAT'));
});

test('concat, compare and wipe', () => {
  const joined = concat(hex('0102'), hex(''), hex('03'));
  expect(joined).toEqual(hex('010203'));
  expect(equalBytes(joined, hex('010203'))).toBe(true);
  expect(equalBytes(joined, hex('010204'))).toBe(false);
  expect(equalBytes(joined, hex('0102'))).toBe(false);
  wipe(joined);
  expect(joined).toEqual(hex('000000'));
});
