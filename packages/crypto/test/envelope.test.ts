import { beforeAll, expect, test } from 'vitest';
import {
  concat,
  type Envelope,
  fromB64url,
  open,
  parseEnvelope,
  ready,
  seal,
  serializeEnvelope,
  toB64url,
  utf8,
} from '../src/index.ts';
import { flip, hex, testKey, withCode } from './helpers.ts';

beforeAll(ready);

const key = testKey(1);
const aad = utf8('mcv:test|context');
const text = utf8('correct horse battery staple');

test('opens the XChaCha20-Poly1305 vector from draft-irtf-cfrg-xchacha A.3', () => {
  const envelope: Envelope = {
    v: 1,
    alg: 'xc20p',
    n: toB64url(hex('404142434445464748494a4b4c4d4e4f5051525354555657')),
    ct: toB64url(
      hex(
        'bd6d179d3e83d43b9576579493c0e939572a1700252bfaccbed2902c21396cbb' +
          '731c7f1b0b4aa6440bf3a82f4eda7e39ae64c6708c54c216cb96b72e1213b452' +
          '2f8c9ba40db5d945b11b69b982c1bb9e3f3fac2bc369488f76b2383565d3fff9' +
          '21f9664c97637da9768812f615c68b13b52ec0875924c1c7987947deafd8780acf49',
      ),
    ),
  };
  const vectorKey = Uint8Array.from({ length: 32 }, (_, i) => 0x80 + i);
  const plaintext = open(vectorKey, envelope, hex('50515253c0c1c2c3c4c5c6c7'));
  expect(Buffer.from(plaintext).toString()).toMatch(/^Ladies and Gentlemen of the class of '99/);
});

test('round-trips and never repeats a nonce', () => {
  const envelopes = Array.from({ length: 1000 }, () => seal(key, text, aad));
  expect(open(key, envelopes[0] as Envelope, aad)).toEqual(text);
  expect(new Set(envelopes.map((e) => e.n)).size).toBe(1000);
  expect(new Set(envelopes.map((e) => e.ct)).size).toBe(1000);
});

test('changing any byte of the ciphertext, nonce, context or key is detected', () => {
  const envelope = seal(key, text, aad);
  const n = fromB64url(envelope.n);
  const ct = fromB64url(envelope.ct);
  const fails = (k: Uint8Array, e: Envelope, a: Uint8Array) => {
    expect(() => open(k, e, a)).toThrow(withCode('DECRYPT_FAILED'));
  };
  n.forEach((_, i) => {
    fails(key, { ...envelope, n: toB64url(flip(n, i)) }, aad);
  });
  ct.forEach((_, i) => {
    fails(key, { ...envelope, ct: toB64url(flip(ct, i)) }, aad);
  });
  aad.forEach((_, i) => {
    fails(key, envelope, flip(aad, i));
  });
  key.forEach((_, i) => {
    fails(flip(key, i), envelope, aad);
  });
  fails(key, { ...envelope, ct: toB64url(ct.slice(0, -1)) }, aad);
  fails(key, { ...envelope, ct: toB64url(concat(ct, hex('00'))) }, aad);
});

test('rejects unknown versions, algorithms and malformed envelopes', () => {
  const good = seal(key, text, aad);
  const bad: unknown[] = [
    null,
    'text',
    {},
    { ...good, v: 2 },
    { ...good, alg: 'aes' },
    { ...good, n: 1 },
    { ...good, ct: null },
    { ...good, extra: true },
    { ...good, n: toB64url(testKey(1, 12)) },
    { ...good, ct: toB64url(testKey(1, 15)) },
    { ...good, ct: '!' },
  ];
  for (const value of bad) {
    expect(() => open(key, value as Envelope, aad)).toThrow(withCode('BAD_FORMAT'));
  }
});

test('rejects keys of the wrong length', () => {
  const envelope = seal(key, text, aad);
  expect(() => seal(testKey(1, 31), text, aad)).toThrow(withCode('BAD_FORMAT'));
  expect(() => open(testKey(1, 33), envelope, aad)).toThrow(withCode('BAD_FORMAT'));
});

test('serializes with a fixed field order and parses strictly', () => {
  const envelope = seal(key, text, aad);
  const { v, alg, n, ct } = envelope;
  expect(serializeEnvelope({ ct, n, alg, v })).toBe(serializeEnvelope(envelope));
  expect(parseEnvelope(serializeEnvelope(envelope))).toEqual(envelope);
  expect(() => parseEnvelope('{')).toThrow(withCode('BAD_FORMAT'));
  expect(() => parseEnvelope('{"v":1}')).toThrow(withCode('BAD_FORMAT'));
});
