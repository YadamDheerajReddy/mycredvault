import * as z from 'zod';
import { envelope, itemId } from './vault-api.ts';

/**
 * Attachments (Doc 04 §7.3). A file is encrypted in chunks of 64 KiB. Eight chunks
 * travel and are stored together as one part, as base64url text, so the Worker never
 * has to convert bytes (its CPU time is limited).
 */

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** Text in the database for all files together. About 250 MB of files. */
export const MAX_STORED_CHARS = 350_000_000;

export const CHUNKS_PER_PART = 8;
const CHUNK = 64 * 1024;
const STORED_CHUNK = CHUNK + 17;
/** A full part. The last part of a file may be shorter. */
export const PART_CHARS = Math.ceil((STORED_CHUNK * CHUNKS_PER_PART * 4) / 3);

export const partsOf = (chunks: number) => Math.ceil(chunks / CHUNKS_PER_PART);

export const fileBody = z.strictObject({
  id: itemId,
  itemId,
  wrappedKey: envelope.max(200),
  header: z.string().regex(/^[\w-]{32}$/),
  metaEnvelope: envelope.max(3000),
  chunkCount: z
    .number()
    .int()
    .min(1)
    .max(MAX_FILE_BYTES / CHUNK),
});
export const filesQuery = z.strictObject({ item: itemId });
export const partNumber = z.coerce
  .number()
  .int()
  .min(0)
  .max(MAX_FILE_BYTES / CHUNK);

export type FileBody = z.output<typeof fileBody>;
export type StoredFile = Omit<FileBody, 'itemId'>;
