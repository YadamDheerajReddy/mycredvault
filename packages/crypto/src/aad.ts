import { CryptoError } from './errors.ts';

/**
 * Associated data for every sealed value (Doc 04 §4.1). It ties a ciphertext to
 * its purpose and owner, so the server cannot swap one for another.
 */
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// IDs are checked so that a "|" inside one can never shift the fields around.
function id(value: string): string {
  if (!UUID.test(value)) throw new CryptoError('BAD_FORMAT', 'Invalid ID.');
  return value;
}

/** Phase 1 supports the password and the Recovery Key. Passkey PRF is P2. */
export type VaultKeySlot = 'kek' | 'recovery';

export const aad = {
  item(userId: string, itemId: string, revision: number) {
    if (!Number.isSafeInteger(revision) || revision < 1) {
      throw new CryptoError('BAD_FORMAT', 'Invalid revision.');
    }
    return `mcv:item:v1|${id(userId)}|${id(itemId)}|${revision}`;
  },
  itemKey: (userId: string, itemId: string) => `mcv:ikey:v1|${id(userId)}|${id(itemId)}`,
  vaultKey: (userId: string, slot: VaultKeySlot) => `mcv:vk:v1|${id(userId)}|${slot}`,
  fileKey: (userId: string, fileId: string) => `mcv:file:v1|${id(userId)}|${id(fileId)}`,
  // The two below are not listed in Doc 04 §4.1. See docs/DECISIONS.md.
  fileMeta: (userId: string, fileId: string) => `mcv:fmeta:v1|${id(userId)}|${id(fileId)}`,
  signingKey: (userId: string) => `mcv:skey:v1|${id(userId)}`,
};
