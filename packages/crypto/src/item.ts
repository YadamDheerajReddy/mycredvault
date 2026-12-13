import { aad } from './aad.ts';
import { fromUtf8, randomBytes, utf8, wipe } from './bytes.ts';
import {
  hashEnvelope,
  open,
  parseEnvelope,
  seal,
  serializeEnvelope,
  TAG_BYTES,
} from './envelope.ts';
import { CryptoError } from './errors.ts';
import { KEY_BYTES } from './kdf.ts';
import { pad512, unpad } from './padding.ts';

/** Exactly what the server stores for an item. */
export type EncryptedItem = {
  id: string;
  revision: number;
  wrappedKey: string;
  envelope: string;
  envelopeHash: string;
  envelopeSize: number;
};

export type PlainItem = {
  id: string;
  revision: number;
  /** JSON-serializable. Validate it with the Zod schemas after decryption. */
  payload: unknown;
  /** The item's current wrapped key. Omit for a new item. */
  wrappedKey?: string;
};

/** Padded JSON bytes. Padding hides the exact size from the server. */
export function encodePayload(payload: unknown): Uint8Array {
  const json = JSON.stringify(payload) as string | undefined;
  if (json === undefined) throw new CryptoError('BAD_FORMAT', 'Payload is not JSON.');
  const plaintext = utf8(json);
  const padded = pad512(plaintext);
  wipe(plaintext);
  return padded;
}

/** Reads and then wipes `padded`. */
export function decodePayload(padded: Uint8Array): unknown {
  const plaintext = unpad(padded);
  try {
    return JSON.parse(fromUtf8(plaintext)) as unknown;
  } finally {
    wipe(padded, plaintext);
  }
}

export function encryptItem(vaultKey: Uint8Array, userId: string, item: PlainItem): EncryptedItem {
  const keyAad = aad.itemKey(userId, item.id);
  const itemAad = aad.item(userId, item.id, item.revision);
  const padded = encodePayload(item.payload);
  const itemKey = item.wrappedKey
    ? open(vaultKey, parseEnvelope(item.wrappedKey), keyAad)
    : randomBytes(KEY_BYTES);
  try {
    const envelope = serializeEnvelope(seal(itemKey, padded, itemAad));
    return {
      id: item.id,
      revision: item.revision,
      wrappedKey: item.wrappedKey ?? serializeEnvelope(seal(vaultKey, itemKey, keyAad)),
      envelope,
      envelopeHash: hashEnvelope(envelope),
      envelopeSize: padded.length + TAG_BYTES,
    };
  } finally {
    wipe(itemKey, padded);
  }
}

export function decryptItem(
  vaultKey: Uint8Array,
  userId: string,
  item: Pick<EncryptedItem, 'id' | 'revision' | 'wrappedKey' | 'envelope'>,
): unknown {
  const itemAad = aad.item(userId, item.id, item.revision);
  const itemKey = open(vaultKey, parseEnvelope(item.wrappedKey), aad.itemKey(userId, item.id));
  try {
    return decodePayload(open(itemKey, parseEnvelope(item.envelope), itemAad));
  } finally {
    wipe(itemKey);
  }
}
