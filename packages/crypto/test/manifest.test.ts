import { createPublicKey, verify } from 'node:crypto';
import { beforeAll, expect, test } from 'vitest';
import {
  buildManifest,
  canonicalJson,
  fromB64url,
  type ManifestItem,
  ready,
  signManifest,
  toB64url,
  utf8,
  verifyManifest,
} from '../src/index.ts';
import { sodium } from '../src/sodium.ts';
import { flip, withCode } from './helpers.ts';

let secret: Uint8Array;
let publicKey: Uint8Array;

beforeAll(async () => {
  await ready();
  ({ privateKey: secret, publicKey } = sodium().crypto_sign_keypair());
});

const items: ManifestItem[] = [
  { id: 'c', revision: 1, envelopeHash: 'hash-c' },
  { id: 'a', revision: 4, envelopeHash: 'hash-a' },
  { id: 'b', revision: 2, envelopeHash: 'hash-b' },
];
const sign = (revision = 5, list = items) => signManifest(secret, buildManifest(revision, list));
const signText = (manifest: string) => ({
  manifest,
  signature: toB64url(sodium().crypto_sign_detached(utf8(manifest), secret)),
});
const because = (reason: string) => expect.objectContaining({ reason }) as Error;

test('canonical JSON sorts keys and drops whitespace', () => {
  expect(canonicalJson({ b: [1, 'x', null, true], a: { d: 1, c: 'é"' } })).toBe(
    '{"a":{"c":"é\\"","d":1},"b":[1,"x",null,true]}',
  );
  for (const bad of [undefined, 1.5, NaN, new Date(), { a: undefined }, () => 1]) {
    expect(() => canonicalJson(bad)).toThrow(withCode('BAD_FORMAT'));
  }
});

test('accepts an untouched vault in any order', () => {
  const signed = sign();
  expect(signed.manifest).toBe(
    '{"items":[["a",4,"hash-a"],["b",2,"hash-b"],["c",1,"hash-c"]],"revision":5}',
  );
  expect(verifyManifest(publicKey, signed, items, 5).revision).toBe(5);
  expect(verifyManifest(publicKey, signed, items.toReversed(), 4).revision).toBe(5);
  expect(verifyManifest(publicKey, sign(0, []), [], 0).items).toEqual([]);
});

test('Node verifies the signature too', () => {
  const { manifest, signature } = sign();
  const jwk = { kty: 'OKP', crv: 'Ed25519', x: toB64url(publicKey) };
  const key = createPublicKey({ key: jwk, format: 'jwk' });
  expect(verify(null, utf8(manifest), key, fromB64url(signature))).toBe(true);
});

test('detects removed, added, repeated, changed and swapped items', () => {
  const signed = sign();
  const [c, a, b] = items as [ManifestItem, ManifestItem, ManifestItem];
  const cases: [ManifestItem[], string][] = [
    [[c, a], 'item_missing'],
    [[...items, { id: 'd', revision: 1, envelopeHash: 'x' }], 'item_unexpected'],
    [[...items, a], 'item_unexpected'],
    [[c, a, { ...b, envelopeHash: 'other' }], 'item_changed'],
    [[c, a, { ...b, revision: 1 }], 'item_changed'],
    [[c, { ...a, id: 'b' }, { ...b, id: 'a' }], 'item_changed'],
  ];
  for (const [list, reason] of cases) {
    expect(() => verifyManifest(publicKey, signed, list, 0)).toThrow(because(reason));
  }
});

test('rejects an older revision', () => {
  expect(() => verifyManifest(publicKey, sign(5), items, 6)).toThrow(because('rollback'));
});

test('rejects any change to the manifest, signature or key', () => {
  const signed = sign();
  const signature = fromB64url(signed.signature);
  const fails = (key: Uint8Array, s: typeof signed) => {
    expect(() => verifyManifest(key, s, items, 0)).toThrow(because('bad_signature'));
  };
  signature.forEach((_, i) => {
    fails(publicKey, { ...signed, signature: toB64url(flip(signature, i)) });
  });
  for (let i = 0; i < signed.manifest.length; i++) {
    const changed = `${signed.manifest.slice(0, i)}~${signed.manifest.slice(i + 1)}`;
    fails(publicKey, { ...signed, manifest: changed });
  }
  fails(publicKey, { ...signed, signature: 'short' });
  fails(sodium().crypto_sign_keypair().publicKey, signed);
});

test('rejects signed text that is not a canonical, sorted manifest', () => {
  const bad = [
    'null',
    '{}',
    '{"items":1,"revision":1}',
    '{"items":[],"revision":-1}',
    '{"items":[1],"revision":1}',
    '{"items":[["a",1]],"revision":1}',
    '{"items":[["a","1","h"]],"revision":1}',
    '{"items":[["b",1,"h"],["a",1,"h"]],"revision":1}',
    '{"items":[["a",1,"h"],["a",1,"h"]],"revision":1}',
    '{"revision":1,"items":[]}',
    '{"items":[],"revision":1, "x":1}',
  ];
  for (const text of bad) {
    expect(() => verifyManifest(publicKey, signText(text), [], 0)).toThrow(because('bad_format'));
  }
});

test('refuses to build a manifest with duplicate items', () => {
  const a = items[1] as ManifestItem;
  expect(() => buildManifest(1, [a, a])).toThrow(withCode('BAD_FORMAT'));
});
