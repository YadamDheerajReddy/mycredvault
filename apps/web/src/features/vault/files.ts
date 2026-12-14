import { fromB64url, toB64url } from '@mcv/crypto';
import { uuidv7 } from '@mcv/shared';
import { CHUNKS_PER_PART, MAX_FILE_BYTES, partsOf, type StoredFile } from '@mcv/shared/files-api';
import type { FileMeta } from '@mcv/shared/vault';
import { api, ApiFailure, request } from '../../lib/api.ts';
import { changeItem, openFile, sealFile } from './store.ts';

/** Attachments (Doc 05 §5.4): encrypted here, then sent in parts of 512 KB. */

const AT_ONCE = 4;
const RETRIES = 3;
const STORED_CHUNK = 64 * 1024 + 17;

/** `fraction` is 0 to 1. */
type Progress = (fraction: number) => void;
export type Attachment = { id: string; meta: FileMeta; stored: StoredFile };

/** Tries again when the network or the server has a bad moment. */
async function patiently<T>(action: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await action();
    } catch (error) {
      const passing =
        error instanceof ApiFailure && (error.code === 'OFFLINE' || error.code === 'INTERNAL');
      if (!passing || attempt === RETRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
}

/** Joins chunks to the parts that travel together. */
async function* inParts(chunks: AsyncIterable<Uint8Array>) {
  let n = 0;
  let part: Uint8Array[] = [];
  const join = () => {
    const bytes = new Uint8Array(part.reduce((sum, { length }) => sum + length, 0));
    let offset = 0;
    for (const chunk of part) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    part = [];
    return { n: n++, text: toB64url(bytes) };
  };
  for await (const chunk of chunks) {
    part.push(chunk);
    if (part.length === CHUNKS_PER_PART) yield join();
  }
  if (part.length > 0) yield join();
}

export async function attach(itemId: string, file: File, onProgress: Progress): Promise<void> {
  if (file.size > MAX_FILE_BYTES) {
    throw new ApiFailure('VALIDATION', 'Files can be up to 25 MB.');
  }
  const id = uuidv7();
  const { chunks, ...sealed } = sealFile(id, file);
  await api('/files', { id, itemId, ...sealed });
  try {
    const parts = inParts(chunks);
    let done = 0;
    const work = async () => {
      for await (const { n, text } of {
        [Symbol.asyncIterator]: () => ({ next: () => parts.next() }),
      }) {
        await patiently(() => api(`/files/${id}/parts/${n}`, text, 'PUT'));
        onProgress(++done / partsOf(sealed.chunkCount));
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
    await patiently(() => api(`/files/${id}/complete`, {}));
    await changeItem(itemId, ({ attachments }) => ({
      attachments: [...attachments, id],
      updatedAt: Date.now(),
    }));
  } catch (error) {
    // If this fails too, the server forgets the upload after a day.
    void api(`/files/${id}`, undefined, 'DELETE').catch(() => undefined);
    throw error;
  }
}

/** The files of an item that can be read. */
export async function listFiles(itemId: string): Promise<Attachment[]> {
  const { files } = await api<{ files: StoredFile[] }>(`/files?item=${itemId}`);
  return files.flatMap((stored) => {
    try {
      return [{ id: stored.id, meta: openFile(stored.id, stored).meta, stored }];
    } catch {
      return [];
    }
  });
}

/** Downloads, checks and decrypts a file. Nothing is returned until all of it is authentic. */
export async function fetchFile({ id, stored }: Attachment, onProgress: Progress): Promise<Blob> {
  const total = partsOf(stored.chunkCount);
  const load = (n: number) =>
    patiently(async () => {
      const res = await request(`/files/${id}/parts/${n}`);
      if (!res.ok) throw new ApiFailure('INTERNAL', 'The file could not be downloaded.');
      return res.text();
    });
  async function* chunks() {
    const ahead: Promise<string>[] = [];
    let next = 0;
    for (let n = 0; n < total; n++) {
      while (ahead.length < AT_ONCE && next < total) {
        const part = load(next++);
        part.catch(() => undefined); // reported when its turn comes
        ahead.push(part);
      }
      const bytes = fromB64url((await ahead.shift()) ?? '');
      onProgress((n + 1) / total);
      for (let at = 0; at < bytes.length; at += STORED_CHUNK) {
        yield bytes.subarray(at, at + STORED_CHUNK);
      }
    }
  }
  return openFile(id, stored).decrypt(chunks());
}

/** For good. The server asks for a passkey: wrap this in `withStepUp`. */
export async function removeFile(itemId: string, id: string): Promise<void> {
  await api(`/files/${id}`, undefined, 'DELETE').catch((error: unknown) => {
    if (!(error instanceof ApiFailure) || error.code !== 'NOT_FOUND') throw error;
  });
  await changeItem(itemId, ({ attachments }) => ({
    attachments: attachments.filter((each) => each !== id),
    updatedAt: Date.now(),
  }));
}
