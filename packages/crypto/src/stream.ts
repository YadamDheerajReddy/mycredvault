import { CryptoError } from './errors.ts';
import { sodium } from './sodium.ts';

/** Attachment encryption with libsodium secretstream (Doc 04 §6). */
export const CHUNK_BYTES = 64 * 1024;
export const CHUNK_OVERHEAD = 17;

type State = ReturnType<
  ReturnType<typeof sodium>['crypto_secretstream_xchacha20poly1305_init_pull']
>;

/** Every file has at least one chunk, so an empty file is authenticated too. */
export const chunkCount = (size: number): number => Math.max(1, Math.ceil(size / CHUNK_BYTES));

/** Use a fresh random key for each file. */
export class FileEncryptor {
  readonly header: Uint8Array;
  #state: State | undefined;

  constructor(key: Uint8Array) {
    const { state, header } = sodium().crypto_secretstream_xchacha20poly1305_init_push(key);
    this.#state = state;
    this.header = header;
  }

  push(chunk: Uint8Array, final: boolean): Uint8Array {
    if (this.#state === undefined) throw new CryptoError('BAD_FORMAT', 'The stream has ended.');
    if (final ? chunk.length > CHUNK_BYTES : chunk.length !== CHUNK_BYTES) {
      throw new CryptoError('BAD_FORMAT', 'Wrong chunk size.');
    }
    const s = sodium();
    const tag = final
      ? s.crypto_secretstream_xchacha20poly1305_TAG_FINAL
      : s.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE;
    const out = s.crypto_secretstream_xchacha20poly1305_push(this.#state, chunk, null, tag);
    if (final) this.#state = undefined;
    return out;
  }
}

/** Detects changed, reordered, repeated, missing and extra chunks. */
export class FileDecryptor {
  #state: State | undefined;

  constructor(key: Uint8Array, header: Uint8Array) {
    const s = sodium();
    if (header.length !== s.crypto_secretstream_xchacha20poly1305_HEADERBYTES) {
      throw new CryptoError('BAD_FORMAT', 'Invalid file header.');
    }
    this.#state = s.crypto_secretstream_xchacha20poly1305_init_pull(header, key);
  }

  pull(chunk: Uint8Array): Uint8Array {
    const s = sodium();
    const result =
      this.#state !== undefined &&
      chunk.length >= CHUNK_OVERHEAD &&
      s.crypto_secretstream_xchacha20poly1305_pull(this.#state, chunk, null);
    if (!result) throw new CryptoError('DECRYPT_FAILED', 'Could not decrypt the file.');
    if (result.tag === s.crypto_secretstream_xchacha20poly1305_TAG_FINAL) this.#state = undefined;
    return result.message;
  }

  /** Call after the last chunk: throws if the file was cut short. */
  finish(): void {
    if (this.#state !== undefined) {
      throw new CryptoError('DECRYPT_FAILED', 'The file is incomplete.');
    }
  }
}

/** Reads the file one chunk at a time, so memory use stays flat. */
export function encryptFile(key: Uint8Array, file: Blob) {
  const encryptor = new FileEncryptor(key);
  async function* chunks(): AsyncGenerator<Uint8Array, void> {
    const count = chunkCount(file.size);
    for (let i = 0; i < count; i++) {
      const part = file.slice(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES);
      yield encryptor.push(new Uint8Array(await part.arrayBuffer()), i === count - 1);
    }
  }
  return { header: encryptor.header, chunks: chunks() };
}

/** Returns the bytes only after the whole file has been authenticated. */
export async function decryptFile(
  key: Uint8Array,
  header: Uint8Array,
  chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
): Promise<Blob> {
  const decryptor = new FileDecryptor(key, header);
  const parts: BlobPart[] = [];
  for await (const chunk of chunks) parts.push(new Uint8Array(decryptor.pull(chunk)));
  decryptor.finish();
  return new Blob(parts);
}
