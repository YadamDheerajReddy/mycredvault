import {
  batchBody,
  exportLogBody,
  importLogBody,
  itemId,
  type ItemRecord,
  type ItemVersion,
  MAX_ENVELOPE_BYTES,
  syncQuery,
  type SyncResult,
  tamperBody,
  TRASH_MS,
  type VaultOp,
} from '@mcv/shared/vault-api';
import { uuidv7 } from '@mcv/shared';
import { and, desc, eq, getTableColumns, gt, lte, or, type SQL, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { Hono } from 'hono';
import { files, users, vaultItemHistory, vaultItems, vaultManifests } from '../db/schema.ts';
import type { AppEnv } from '../env.ts';
import { alert } from '../lib/alerts.ts';
import { auditEvent } from '../lib/audit.ts';
import { conflict, invalid, needsStepup, notFound } from '../lib/errors.ts';
import { body, ok, valid } from '../lib/http.ts';
import { stepupActive } from '../lib/sessions.ts';
import { sha256 } from '../lib/tokens.ts';
import { limitSession, requireSession, requireStepup } from '../middleware/guards.ts';

const PAGE = 200;
const KEEP_VERSIONS = 10;
const KEEP_MANIFESTS = 21;
const TAG_BYTES = 16;

/** A list of ids as one SQL parameter, because D1 allows only 100 per query. */
const idList = (ids: string[]) => sql`(SELECT value FROM json_each(${JSON.stringify(ids)}))`;
const inList = (column: SQLiteColumn, list: SQL) => sql`${column} IN ${list}`;

/** Checks the size and hash of an envelope and returns the row to store. */
async function toRow(op: Extract<VaultOp, { op: 'put' }>) {
  const { ct } = JSON.parse(op.envelope) as { ct: string };
  const size = Math.floor((ct.length * 3) / 4);
  const padded = size - TAG_BYTES;
  if (size > MAX_ENVELOPE_BYTES || padded <= 0 || padded % 512 !== 0) throw invalid();
  if ((await sha256(op.envelope)) !== op.envelopeHash) throw invalid();
  return { ...op, size };
}

export const vault = new Hono<AppEnv>()
  .use(requireSession, limitSession)

  .get('/sync', async (c) => {
    const { since, after } = valid(syncQuery, c.req.query());
    const userId = c.get('session').user.id;
    const db = drizzle(c.env.DB);
    const newer = gt(vaultItems.vaultRevision, since);
    const samePage = after && and(eq(vaultItems.vaultRevision, since), gt(vaultItems.id, after));
    // One batch, so the items, the revision and the manifest belong together.
    const [items, [user], [manifest]] = await db.batch([
      db
        .select({
          id: vaultItems.id,
          revision: vaultItems.revision,
          vaultRevision: vaultItems.vaultRevision,
          wrappedKey: vaultItems.wrappedKey,
          envelope: vaultItems.envelope,
        })
        .from(vaultItems)
        .where(and(eq(vaultItems.userId, userId), samePage ? or(samePage, newer) : newer))
        .orderBy(vaultItems.vaultRevision, vaultItems.id)
        .limit(PAGE),
      db.select({ revision: users.vaultRevision }).from(users).where(eq(users.id, userId)),
      db
        .select({ manifest: vaultManifests.manifest, signature: vaultManifests.signature })
        .from(vaultManifests)
        .where(eq(vaultManifests.userId, userId))
        .orderBy(desc(vaultManifests.vaultRevision))
        .limit(1),
    ]);
    const vaultRevision = user?.revision ?? 0;
    const last = items.length === PAGE ? items.at(-1) : undefined;
    const unchanged = !after && since === vaultRevision;
    return ok<SyncResult>(c, {
      vaultRevision,
      items: items.map(({ id, revision, wrappedKey, envelope }) => ({
        id,
        revision,
        wrappedKey,
        envelope,
      })),
      manifest: last || unchanged ? null : (manifest ?? null),
      next: last ? { since: last.vaultRevision, after: last.id } : null,
    });
  })

  .post('/batch', async (c) => {
    const session = c.get('session');
    const { baseRevision, ops, manifest, signature } = await body(c, batchBody);
    const userId = session.user.id;
    const next = baseRevision + 1;
    if (session.user.vaultRevision !== baseRevision) throw conflict();
    // The browser verifies signatures. This only catches a manifest for another revision.
    if (!manifest.endsWith(`],"revision":${next}}`)) throw invalid();
    const puts = await Promise.all(ops.filter((op) => op.op === 'put').map(toRow));
    const deleted = ops.filter((op) => op.op === 'delete').map((op) => op.id);

    const db = drizzle(c.env.DB);
    const now = Date.now();
    const stored = await db
      .select({
        id: vaultItems.id,
        revision: vaultItems.revision,
        deletedAt: vaultItems.deletedAt,
      })
      .from(vaultItems)
      .where(
        and(eq(vaultItems.userId, userId), inList(vaultItems.id, idList(ops.map((op) => op.id)))),
      );
    const current = new Map(stored.map((item) => [item.id, item]));
    if (puts.some((op) => op.revision !== (current.get(op.id)?.revision ?? 0) + 1))
      throw conflict();
    for (const id of deleted) {
      const item = current.get(id);
      if (!item) throw conflict();
      const trashExpired = item.deletedAt !== null && item.deletedAt <= now - TRASH_MS;
      if (!trashExpired && !stepupActive(session)) throw needsStepup();
    }

    const changed = idList(puts.map((op) => op.id));
    const statements = [
      // If another device was faster, this inserts NULL, which is not allowed, and
      // the whole batch is undone. So the checks above still hold below.
      db.insert(vaultManifests).values({
        id: uuidv7(now),
        userId,
        vaultRevision: sql`(SELECT ${next} FROM users WHERE id = ${userId} AND vault_revision = ${baseRevision})`,
        manifest,
        signature,
        createdAt: now,
      }),
      db.update(users).set({ vaultRevision: next }).where(eq(users.id, userId)),
      db.insert(vaultItemHistory).select(sql`
        SELECT id || ':' || revision, id, user_id, revision, wrapped_key, envelope, updated_at
        FROM vault_items WHERE id IN ${changed} AND user_id = ${userId}`),
      // Columns in the order of the table. "WHERE true" keeps SQLite from reading
      // ON CONFLICT as part of a join.
      db
        .insert(vaultItems)
        .select(
          sql`
        SELECT value ->> 'id', ${userId}, value ->> 'revision', ${next}, value ->> 'wrappedKey',
          value ->> 'envelope', value ->> 'size', value ->> 'envelopeHash',
          CASE WHEN value ->> 'trashed' THEN ${now} END, ${now}, ${now}
        FROM json_each(${JSON.stringify(puts)}) WHERE true`,
        )
        .onConflictDoUpdate({
          target: vaultItems.id,
          set: {
            revision: sql`excluded.revision`,
            vaultRevision: next,
            wrappedKey: sql`excluded.wrapped_key`,
            envelope: sql`excluded.envelope`,
            envelopeSize: sql`excluded.envelope_size`,
            envelopeHash: sql`excluded.envelope_hash`,
            // Trashed items keep the date they were first trashed on.
            deletedAt: sql`CASE WHEN excluded.deleted_at IS NOT NULL
              THEN COALESCE(vault_items.deleted_at, excluded.deleted_at) END`,
            updatedAt: now,
          },
          setWhere: eq(vaultItems.userId, userId),
        }),
      db.delete(vaultItemHistory).where(
        and(
          inList(vaultItemHistory.itemId, changed),
          sql`${vaultItemHistory.revision} < (SELECT revision FROM vault_items
            WHERE id = ${vaultItemHistory.itemId}) - ${KEEP_VERSIONS}`,
        ),
      ),
      db.delete(files).where(and(inList(files.itemId, idList(deleted)), eq(files.userId, userId))),
      db
        .delete(vaultItems)
        .where(and(inList(vaultItems.id, idList(deleted)), eq(vaultItems.userId, userId))),
      db
        .delete(vaultManifests)
        .where(
          and(
            eq(vaultManifests.userId, userId),
            lte(vaultManifests.vaultRevision, next - KEEP_MANIFESTS),
          ),
        ),
    ] as const;
    try {
      await db.batch(statements);
    } catch (error) {
      const [user] = await db
        .select({ revision: users.vaultRevision })
        .from(users)
        .where(eq(users.id, userId));
      if (user?.revision !== baseRevision) throw conflict();
      throw error;
    }
    return ok(c, { vaultRevision: next });
  })

  // X-Ray Mode: the whole row with the names of its columns, to show that nothing in
  // it can be read. New columns appear here by themselves.
  .get('/items/:id', async (c) => {
    const id = valid(itemId, c.req.param('id'));
    const [row] = await drizzle(c.env.DB)
      .select()
      .from(vaultItems)
      .where(and(eq(vaultItems.id, id), eq(vaultItems.userId, c.get('session').user.id)));
    if (!row) throw notFound('This item is not on the server.');
    const record: ItemRecord = {};
    for (const [key, { name }] of Object.entries(getTableColumns(vaultItems))) {
      record[name] = row[key as keyof typeof row];
    }
    return ok(c, { record });
  })

  .get('/items/:id/history', async (c) => {
    const id = valid(itemId, c.req.param('id'));
    const versions: ItemVersion[] = await drizzle(c.env.DB)
      .select({
        revision: vaultItemHistory.revision,
        wrappedKey: vaultItemHistory.wrappedKey,
        envelope: vaultItemHistory.envelope,
        createdAt: vaultItemHistory.createdAt,
      })
      .from(vaultItemHistory)
      .where(
        and(eq(vaultItemHistory.itemId, id), eq(vaultItemHistory.userId, c.get('session').user.id)),
      )
      .orderBy(desc(vaultItemHistory.revision));
    return ok(c, { versions });
  })

  // The browser found that the vault does not match what the owner's devices signed.
  .post('/tamper', async (c) => {
    const detail = await body(c, tamperBody);
    const { id: sessionId, user } = c.get('session');
    await auditEvent(c, 'vault.tamper_detected', { userId: user.id, sessionId, detail });
    alert(c, 'vault.tamper_detected', user);
    return ok(c, {});
  })

  // The browser exports and imports by itself. These keep the activity log complete, and
  // the first one makes the browser ask for a passkey before an export.
  .post('/export/log', requireStepup, async (c) => {
    const detail = await body(c, exportLogBody);
    const { id: sessionId, user } = c.get('session');
    await auditEvent(c, 'vault.export', { userId: user.id, sessionId, detail });
    alert(c, 'vault.export', user);
    return ok(c, {});
  })
  .post('/import/log', async (c) => {
    const detail = await body(c, importLogBody);
    const { id: sessionId, user } = c.get('session');
    await auditEvent(c, 'vault.import', { userId: user.id, sessionId, detail });
    return ok(c, {});
  });
