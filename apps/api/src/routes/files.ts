import {
  CHUNKS_PER_PART,
  fileBody,
  filesQuery,
  MAX_STORED_CHARS,
  PART_CHARS,
  partNumber,
  partsOf,
  type StoredFile,
} from '@mcv/shared/files-api';
import { itemId } from '@mcv/shared/vault-api';
import { and, count, eq, sql, sum } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { Hono } from 'hono';
import { fileParts, files as table, vaultItems } from '../db/schema.ts';
import type { AppEnv } from '../env.ts';
import { ApiFault, invalid, needsStepup, notFound } from '../lib/errors.ts';
import { body, type Ctx, ok, valid } from '../lib/http.ts';
import { stepupActive } from '../lib/sessions.ts';
import { limitSession, requireSession } from '../middleware/guards.ts';

const missing = () => notFound('This file is not on the server.');

/** The file in the address, if it belongs to the owner. */
async function fileOf(c: Ctx, status?: 'uploading' | 'complete') {
  const id = valid(itemId, c.req.param('id'));
  const [file] = await drizzle(c.env.DB)
    .select()
    .from(table)
    .where(and(eq(table.id, id), eq(table.userId, c.get('session').user.id)));
  if (!file || (status && file.status !== status)) throw missing();
  return file;
}

/** Encrypted attachments. The server learns their size and which item they belong to. */
export const files = new Hono<AppEnv>()
  .use(requireSession, limitSession)

  .get('/', async (c) => {
    const { item } = valid(filesQuery, c.req.query());
    const list = await drizzle(c.env.DB)
      .select({
        id: table.id,
        wrappedKey: table.wrappedKey,
        header: table.header,
        metaEnvelope: table.metaEnvelope,
        chunkCount: table.chunkCount,
      })
      .from(table)
      .where(
        and(
          eq(table.itemId, item),
          eq(table.userId, c.get('session').user.id),
          eq(table.status, 'complete'),
        ),
      );
    return ok<{ files: StoredFile[] }>(c, { files: list });
  })

  .post('/', async (c) => {
    const file = await body(c, fileBody);
    const userId = c.get('session').user.id;
    const db = drizzle(c.env.DB);
    const [items, [used], same] = await db.batch([
      db
        .select({ id: vaultItems.id })
        .from(vaultItems)
        .where(and(eq(vaultItems.id, file.itemId), eq(vaultItems.userId, userId))),
      db
        .select({ chars: sum(table.storedBytes).mapWith(Number) })
        .from(table)
        .where(eq(table.userId, userId)),
      db.select({ id: table.id }).from(table).where(eq(table.id, file.id)),
    ]);
    if (items.length === 0 || same.length > 0) throw invalid();
    // Room for the whole file is set aside now, so it cannot run out halfway.
    const storedBytes = Math.ceil((file.chunkCount * PART_CHARS) / CHUNKS_PER_PART);
    if ((used?.chars ?? 0) + storedBytes > MAX_STORED_CHARS) {
      throw new ApiFault('VALIDATION', 413, 'Your vault has no room left for this file.');
    }
    await db
      .insert(table)
      .values({ ...file, userId, storedBytes, status: 'uploading', createdAt: Date.now() });
    return ok(c, {});
  })

  // Sending the same part again replaces it, so the browser may retry.
  .put('/:id/parts/:n', async (c) => {
    const { id: fileId, chunkCount } = await fileOf(c, 'uploading');
    const part = valid(partNumber, c.req.param('n'));
    const data = await c.req.text();
    const last = partsOf(chunkCount) - 1;
    const rightSize = part === last ? data.length <= PART_CHARS : data.length === PART_CHARS;
    if (part > last || !rightSize || !/^[\w-]+$/.test(data)) throw invalid();
    await drizzle(c.env.DB)
      .insert(fileParts)
      .values({ fileId, part, data })
      .onConflictDoUpdate({ target: [fileParts.fileId, fileParts.part], set: { data } });
    return ok(c, {});
  })

  .post('/:id/complete', async (c) => {
    const { id, chunkCount } = await fileOf(c); // again is fine: the first answer may be lost
    const db = drizzle(c.env.DB);
    const [stored] = await db
      .select({ parts: count(), chars: sql<number>`COALESCE(SUM(LENGTH(data)), 0)` })
      .from(fileParts)
      .where(eq(fileParts.fileId, id));
    if (stored?.parts !== partsOf(chunkCount)) throw invalid();
    await db
      .update(table)
      .set({ status: 'complete', storedBytes: stored.chars })
      .where(eq(table.id, id));
    return ok(c, {});
  })

  .get('/:id/parts/:n', async (c) => {
    const { id } = await fileOf(c, 'complete');
    const part = valid(partNumber, c.req.param('n'));
    const [row] = await drizzle(c.env.DB)
      .select({ data: fileParts.data })
      .from(fileParts)
      .where(and(eq(fileParts.fileId, id), eq(fileParts.part, part)));
    if (!row) throw missing();
    return c.text(row.data);
  })

  // For good, so it takes a passkey, like deleting an item. Giving up an upload does not.
  .delete('/:id', async (c) => {
    const { id, status } = await fileOf(c);
    if (status === 'complete' && !stepupActive(c.get('session'))) throw needsStepup();
    await drizzle(c.env.DB).delete(table).where(eq(table.id, id));
    return ok(c, {});
  });
