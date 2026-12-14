import * as z from 'zod';

/** Request bodies and responses for /api/vault (Doc 04 §7.2, changed by DECISIONS.md 25-27). */

export const MAX_OPS = 100;
export const MAX_VAULT_BODY_BYTES = 1024 * 1024;
/** Padded payload plus its 16-byte tag. */
export const MAX_ENVELOPE_BYTES = 64 * 1024;
export const TRASH_DAYS = 30;
export const TRASH_MS = TRASH_DAYS * 24 * 60 * 60_000;

const MAX_ENVELOPE_CHARS = Math.ceil((MAX_ENVELOPE_BYTES * 4) / 3) + 100;

export const itemId = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const envelope = z
  .string()
  .max(MAX_ENVELOPE_CHARS)
  .regex(/^\{"v":1,"alg":"xc20p","n":"[\w-]{32}","ct":"[\w-]+"\}$/);

const putOp = z.strictObject({
  op: z.literal('put'),
  id: itemId,
  /** 1 for a new item, otherwise one more than the stored revision. */
  revision: count.min(1),
  wrappedKey: envelope.max(200),
  envelope,
  envelopeHash: z.string().regex(/^[\w-]{43}$/),
  /** Starts the 30 days after which the item may be deleted without a passkey. */
  trashed: z.boolean(),
});
const deleteOp = z.strictObject({ op: z.literal('delete'), id: itemId });

/**
 * Every change to the vault, as one all-or-nothing step: the items and the signed
 * manifest that describes the vault after it.
 */
export const batchBody = z.strictObject({
  /** The vault revision these changes were made against. */
  baseRevision: count,
  ops: z
    .array(z.discriminatedUnion('op', [putOp, deleteOp]))
    .min(1)
    .max(MAX_OPS)
    .refine((ops) => new Set(ops.map((op) => op.id)).size === ops.length),
  manifest: z.string().min(1).max(MAX_VAULT_BODY_BYTES),
  signature: z.string().regex(/^[\w-]{86}$/),
});

/** `after` continues a page: items of revision `since` with a larger id, and everything newer. */
export const syncQuery = z.strictObject({
  since: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  after: itemId.optional(),
});

export const tamperBody = z.strictObject({
  reason: z.enum([
    'bad_signature',
    'bad_format',
    'rollback',
    'item_missing',
    'item_unexpected',
    'item_changed',
  ]),
  expected: count,
  actual: count,
});

export const EXPORT_FORMATS = ['mcv', 'csv', 'json'] as const;
export const IMPORT_SOURCES = ['bitwarden', 'browser', 'csv', 'mcv'] as const;
/** Only for the activity log. */
export const exportLogBody = z.strictObject({ format: z.enum(EXPORT_FORMATS) });
export const importLogBody = z.strictObject({ source: z.enum(IMPORT_SOURCES), count });

export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export type ImportSource = (typeof IMPORT_SOURCES)[number];
export type BatchBody = z.output<typeof batchBody>;
export type VaultOp = BatchBody['ops'][number];
export type TamperReport = z.output<typeof tamperBody>;

export type SyncedItem = { id: string; revision: number; wrappedKey: string; envelope: string };
export type SyncResult = {
  vaultRevision: number;
  items: SyncedItem[];
  /** Comes with the last page. null if nothing changed since `since`. */
  manifest: { manifest: string; signature: string } | null;
  next: { since: number; after: string } | null;
};
/** One row of the table, exactly as the server stores it. Shown in X-Ray Mode. */
export type ItemRecord = Record<string, string | number | null>;
export type ItemVersion = Omit<SyncedItem, 'id'> & { createdAt: number };
