import { beforeAll, expect, test } from 'vitest';
import {
  decryptFile,
  fromB64url,
  KeyRing,
  openExport,
  parseRecoveryKey,
  ready,
} from '../src/index.ts';
import fixture from './fixtures/v1.json' with { type: 'json' };
import { OTHER, testKey, USER } from './helpers.ts';

/**
 * Data saved by version 1 of the format, with throwaway test keys. If a test
 * here fails, existing vaults would stop opening: fix the code, not the fixture.
 */
beforeAll(ready);

test('opens a version 1 vault with the password', async () => {
  const ring = new KeyRing();
  await ring.unlock(USER, testKey(2, 64), fixture.keys);
  expect(ring.decryptItem(fixture.item)).toEqual({ v: 1, title: 'Frozen' });
  expect(ring.verifyManifest(fixture.manifest, [fixture.item], 7).revision).toBe(7);

  const { fileKey, meta } = ring.openFileKey(OTHER, fixture.file);
  expect(meta).toEqual({ name: 'frozen.txt' });
  const chunks = fixture.file.chunks.map(fromB64url);
  const file = await decryptFile(fileKey, fromB64url(fixture.file.header), chunks);
  expect(await file.text()).toBe('frozen file');
});

test('opens a version 1 vault with the Recovery Key', async () => {
  const ring = new KeyRing();
  await ring.unlockWithRecoveryKey(USER, parseRecoveryKey(fixture.recoveryText), fixture.keys);
  expect(ring.decryptItem(fixture.item)).toEqual({ v: 1, title: 'Frozen' });
});

test('opens a version 1 export', () => {
  expect(openExport('frozen passphrase', JSON.stringify(fixture.export))).toEqual({
    title: 'Frozen',
  });
});
