import { aad, type VaultKeySlot } from './aad.ts';
import { equalBytes, fromB64url, randomBytes, toB64url, wipe } from './bytes.ts';
import { hashEnvelope, open, parseEnvelope, seal, serializeEnvelope } from './envelope.ts';
import { CryptoError } from './errors.ts';
import {
  decodePayload,
  decryptItem,
  encodePayload,
  encryptItem,
  type EncryptedItem,
  type PlainItem,
} from './item.ts';
import { deriveKek, deriveRecovery, KEY_BYTES } from './kdf.ts';
import {
  buildManifest,
  type Manifest,
  type ManifestItem,
  signManifest,
  type SignedManifest,
  TamperError,
  verifyManifest,
} from './manifest.ts';
import { generateRecoveryKey } from './recovery.ts';
import { sodium } from './sodium.ts';

/** Key material the server stores. Useless without the password or Recovery Key. */
export type WrappedKeys = {
  wrappedVkKek: string;
  wrappedVkRecovery: string;
  recoveryVerifier: string;
  wrappedSigningKey: string;
  signingPublicKey: string;
};

type SigningKeys = Pick<WrappedKeys, 'wrappedSigningKey' | 'signingPublicKey'>;
type StoredItem = Pick<EncryptedItem, 'id' | 'revision' | 'wrappedKey' | 'envelope'>;
type Secrets = { userId: string; vaultKey: Uint8Array; signingKey: Uint8Array };

/**
 * Holds the keys while the vault is unlocked. There are no key getters: callers
 * ask for an operation. Keep one instance, outside React state.
 */
export class KeyRing {
  #secrets: Secrets | undefined;

  get unlocked(): boolean {
    return this.#secrets !== undefined;
  }

  /** Zeroes every key. Safe to call more than once. */
  wipe(): void {
    if (this.#secrets) wipe(this.#secrets.vaultKey, this.#secrets.signingKey);
    this.#secrets = undefined;
  }

  /**
   * First run: makes the vault key, signing key and Recovery Key.
   * Show `recoveryKey` once, then wipe it. Wipes `exportKey`.
   */
  async create(
    userId: string,
    exportKey: Uint8Array,
  ): Promise<{ keys: WrappedKeys; recoveryKey: Uint8Array }> {
    const signingAad = aad.signingKey(userId);
    const kek = await takeKek(exportKey);
    const pair = sodium().crypto_sign_keypair();
    const vaultKey = randomBytes(KEY_BYTES);
    this.#load({ userId, vaultKey, signingKey: pair.privateKey });

    const wrappedVkKek = this.#wrapVaultKey(kek, 'kek');
    wipe(kek);
    const wrappedSigningKey = serializeEnvelope(seal(vaultKey, pair.privateKey, signingAad));
    const signingPublicKey = toB64url(pair.publicKey);
    const { recoveryKey, ...recovery } = await this.rotateRecoveryKey();
    return {
      recoveryKey,
      keys: { wrappedVkKek, wrappedSigningKey, signingPublicKey, ...recovery },
    };
  }

  /** Wipes `exportKey`. */
  async unlock(
    userId: string,
    exportKey: Uint8Array,
    keys: SigningKeys & Pick<WrappedKeys, 'wrappedVkKek'>,
  ): Promise<void> {
    const kek = await takeKek(exportKey);
    this.#unlock(userId, kek, 'kek', keys.wrappedVkKek, keys);
  }

  async unlockWithRecoveryKey(
    userId: string,
    recoveryKey: Uint8Array,
    keys: SigningKeys & Pick<WrappedKeys, 'wrappedVkRecovery'>,
  ): Promise<void> {
    const { kek, auth } = await deriveRecovery(recoveryKey);
    wipe(auth);
    this.#unlock(userId, kek, 'recovery', keys.wrappedVkRecovery, keys);
  }

  /** New master password: only the vault key is wrapped again. Wipes `exportKey`. */
  async rewrapForPassword(exportKey: Uint8Array): Promise<string> {
    const kek = await takeKek(exportKey);
    try {
      return this.#wrapVaultKey(kek, 'kek');
    } finally {
      wipe(kek);
    }
  }

  /** Makes a new Recovery Key. The old one stops working once the server saves this. */
  async rotateRecoveryKey(): Promise<{
    recoveryKey: Uint8Array;
    wrappedVkRecovery: string;
    recoveryVerifier: string;
  }> {
    const recoveryKey = generateRecoveryKey();
    const { kek, auth, verifier } = await deriveRecovery(recoveryKey);
    try {
      const wrappedVkRecovery = this.#wrapVaultKey(kek, 'recovery');
      return { recoveryKey, wrappedVkRecovery, recoveryVerifier: verifier };
    } finally {
      wipe(kek, auth);
    }
  }

  encryptItem(item: PlainItem): EncryptedItem {
    const { vaultKey, userId } = this.#open;
    return encryptItem(vaultKey, userId, item);
  }

  decryptItem(item: StoredItem): unknown {
    const { vaultKey, userId } = this.#open;
    return decryptItem(vaultKey, userId, item);
  }

  signManifest(revision: number, items: ManifestItem[]): SignedManifest {
    return signManifest(this.#open.signingKey, buildManifest(revision, items));
  }

  /** Throws TamperError. Hashes the received envelopes itself. */
  verifyManifest(signed: SignedManifest, items: StoredItem[], lastSeen: number): Manifest {
    const publicKey = sodium().crypto_sign_ed25519_sk_to_pk(this.#open.signingKey);
    const hashed = items.map(({ id, revision, envelope }) => ({
      id,
      revision,
      envelopeHash: hashEnvelope(envelope),
    }));
    return verifyManifest(publicKey, signed, hashed, lastSeen);
  }

  /** `meta` is the file's name, type and size. Wipe `fileKey` after the upload. */
  createFileKey(fileId: string, meta: unknown) {
    const { vaultKey, userId } = this.#open;
    const metaAad = aad.fileMeta(userId, fileId);
    const fileKey = randomBytes(KEY_BYTES);
    return {
      fileKey,
      wrappedKey: serializeEnvelope(seal(vaultKey, fileKey, aad.fileKey(userId, fileId))),
      metaEnvelope: serializeEnvelope(seal(vaultKey, encodePayload(meta), metaAad)),
    };
  }

  openFileKey(fileId: string, file: { wrappedKey: string; metaEnvelope: string }) {
    const { vaultKey, userId } = this.#open;
    const metaAad = aad.fileMeta(userId, fileId);
    return {
      meta: decodePayload(open(vaultKey, parseEnvelope(file.metaEnvelope), metaAad)),
      fileKey: open(vaultKey, parseEnvelope(file.wrappedKey), aad.fileKey(userId, fileId)),
    };
  }

  get #open(): Secrets {
    if (!this.#secrets) throw new CryptoError('LOCKED', 'The vault is locked.');
    return this.#secrets;
  }

  #load(secrets: Secrets) {
    this.wipe();
    this.#secrets = secrets;
  }

  #wrapVaultKey(kek: Uint8Array, slot: VaultKeySlot): string {
    const { vaultKey, userId } = this.#open;
    return serializeEnvelope(seal(kek, vaultKey, aad.vaultKey(userId, slot)));
  }

  #unlock(
    userId: string,
    kek: Uint8Array,
    slot: VaultKeySlot,
    wrappedVk: string,
    keys: SigningKeys,
  ) {
    let vaultKey: Uint8Array;
    try {
      vaultKey = open(kek, parseEnvelope(wrappedVk), aad.vaultKey(userId, slot));
    } finally {
      wipe(kek);
    }
    try {
      const wrapped = parseEnvelope(keys.wrappedSigningKey);
      const signingKey = open(vaultKey, wrapped, aad.signingKey(userId));
      const publicKey = sodium().crypto_sign_ed25519_sk_to_pk(signingKey);
      if (!equalBytes(publicKey, fromB64url(keys.signingPublicKey))) {
        wipe(signingKey);
        throw new TamperError('bad_signature');
      }
      this.#load({ userId, vaultKey, signingKey });
    } catch (error) {
      wipe(vaultKey);
      throw error;
    }
  }
}

async function takeKek(exportKey: Uint8Array): Promise<Uint8Array> {
  try {
    return await deriveKek(exportKey);
  } finally {
    wipe(exportKey);
  }
}
