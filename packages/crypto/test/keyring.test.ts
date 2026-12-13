import { inspect } from 'node:util';
import { beforeAll, expect, test } from 'vitest';
import {
  deriveRecovery,
  fromB64url,
  KeyRing,
  parseEnvelope,
  ready,
  serializeEnvelope,
  toB64url,
} from '../src/index.ts';
import { flip, ITEM, OTHER, testKey, toHex, USER, withCode } from './helpers.ts';

beforeAll(ready);

// Functions that consume the export key wipe it, so every call needs a new one.
const exportKey = (fill = 2) => testKey(fill, 64);
const payload = { title: 'GitHub' };

async function setup() {
  const ring = new KeyRing();
  const { keys, recoveryKey } = await ring.create(USER, exportKey());
  const item = ring.encryptItem({ id: ITEM, revision: 1, payload });
  return { ring, keys, recoveryKey, item };
}

test('create, lock, then unlock with the password', async () => {
  const { ring, keys, item } = await setup();
  expect(ring.unlocked).toBe(true);
  ring.wipe();
  ring.wipe();
  expect(ring.unlocked).toBe(false);
  await ring.unlock(USER, exportKey(), keys);
  expect(ring.decryptItem(item)).toEqual(payload);
});

test('unlocks with the Recovery Key and then sets a new password', async () => {
  const { keys, recoveryKey, item } = await setup();
  expect(keys.recoveryVerifier).toBe((await deriveRecovery(recoveryKey)).verifier);
  const ring = new KeyRing();
  await ring.unlockWithRecoveryKey(USER, recoveryKey, keys);
  const wrappedVkKek = await ring.rewrapForPassword(exportKey(5));

  const next = new KeyRing();
  await next.unlock(USER, exportKey(5), { ...keys, wrappedVkKek });
  expect(next.decryptItem(item)).toEqual(payload);
  await expect(next.unlock(USER, exportKey(), { ...keys, wrappedVkKek })).rejects.toThrow(
    withCode('DECRYPT_FAILED'),
  );
});

test('a new Recovery Key replaces the old one', async () => {
  const { ring, keys, recoveryKey, item } = await setup();
  const { recoveryKey: newKey, ...changed } = await ring.rotateRecoveryKey();
  const nextKeys = { ...keys, ...changed };
  const other = new KeyRing();
  await expect(other.unlockWithRecoveryKey(USER, recoveryKey, nextKeys)).rejects.toThrow(
    withCode('DECRYPT_FAILED'),
  );
  await other.unlockWithRecoveryKey(USER, newKey, nextKeys);
  expect(other.decryptItem(item)).toEqual(payload);
});

test('failed unlocks leave the keyring locked', async () => {
  const { keys } = await setup();
  const { keys: foreign } = await setup();
  const ring = new KeyRing();
  const wrapped = parseEnvelope(keys.wrappedSigningKey);
  const damaged = serializeEnvelope({
    ...wrapped,
    ct: toB64url(flip(fromB64url(wrapped.ct), 0)),
  });
  const attempts: [() => Promise<void>, object][] = [
    [() => ring.unlock(USER, exportKey(3), keys), { code: 'DECRYPT_FAILED' }],
    [() => ring.unlock(OTHER, exportKey(), keys), { code: 'DECRYPT_FAILED' }],
    [
      () => ring.unlock(USER, exportKey(), { ...keys, wrappedVkKek: keys.wrappedVkRecovery }),
      { code: 'DECRYPT_FAILED' },
    ],
    [
      () => ring.unlock(USER, exportKey(), { ...keys, wrappedSigningKey: damaged }),
      { code: 'DECRYPT_FAILED' },
    ],
    [
      () => ring.unlock(USER, exportKey(), { ...keys, signingPublicKey: foreign.signingPublicKey }),
      { reason: 'bad_signature' },
    ],
  ];
  for (const [attempt, expected] of attempts)
    await expect(attempt()).rejects.toMatchObject(expected);
  expect(ring.unlocked).toBe(false);
});

test('does nothing while locked', async () => {
  const { ring, item } = await setup();
  const signed = ring.signManifest(1, [item]);
  ring.wipe();
  const locked = withCode('LOCKED');
  expect(() => ring.encryptItem({ id: ITEM, revision: 1, payload })).toThrow(locked);
  expect(() => ring.decryptItem(item)).toThrow(locked);
  expect(() => ring.signManifest(1, [])).toThrow(locked);
  expect(() => ring.verifyManifest(signed, [item], 0)).toThrow(locked);
  expect(() => ring.createFileKey(OTHER, {})).toThrow(locked);
  await expect(ring.rotateRecoveryKey()).rejects.toThrow(locked);
  await expect(ring.rewrapForPassword(exportKey())).rejects.toThrow(locked);
});

test('wipes the export key and never shows its own keys', async () => {
  const ring = new KeyRing();
  const secret = exportKey();
  await ring.create(USER, secret);
  expect(toHex(secret)).toBe('00'.repeat(64));
  expect(Object.keys(ring)).toEqual([]);
  expect(JSON.stringify(ring)).toBe('{}');
  expect(inspect(ring, { depth: 5, showHidden: true })).not.toMatch(/Uint8Array|vaultKey/);
});

test('signs and verifies the vault, hashing the envelopes itself', async () => {
  const { ring, item } = await setup();
  const signed = ring.signManifest(1, [item]);
  expect(ring.verifyManifest(signed, [item], 1).revision).toBe(1);
  const swapped = ring.encryptItem({ id: ITEM, revision: 1, payload: { title: 'Other' } });
  // A server that lies about the hash gains nothing.
  const lying = { ...swapped, envelopeHash: item.envelopeHash };
  expect(() => ring.verifyManifest(signed, [lying], 1)).toThrow('item_changed');
});

test('file keys and details are tied to their file', async () => {
  const { ring } = await setup();
  const meta = { name: 'passport.pdf', type: 'application/pdf', size: 1234 };
  const { fileKey, ...stored } = ring.createFileKey(OTHER, meta);
  expect(ring.openFileKey(OTHER, stored)).toEqual({ fileKey, meta });
  expect(JSON.stringify(stored)).not.toContain('passport');
  expect(() => ring.openFileKey(ITEM, stored)).toThrow(withCode('DECRYPT_FAILED'));
  const swapped = { wrappedKey: stored.metaEnvelope, metaEnvelope: stored.metaEnvelope };
  expect(() => ring.openFileKey(OTHER, swapped)).toThrow(withCode('DECRYPT_FAILED'));
});
