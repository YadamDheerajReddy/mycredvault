import * as z from 'zod';

/**
 * What is inside an encrypted item (Doc 04 §4). Only the browser ever sees this.
 * Fields this version does not know are kept, so an old tab cannot drop new data.
 */

// The CSP forbids the code generation Zod would otherwise try. Must come first.
z.config({ jitless: true });

const line = z.string().max(500);
const secret = z.string().max(10_000);
const date = z.iso.date();
const time = z.number().int();

const base = {
  schema: z.literal(1),
  title: line.min(1),
  folderId: z.string().optional(),
  tags: z.array(z.string().min(1).max(50)).max(20),
  favorite: z.boolean(),
  archived: z.boolean(),
  notes: z.string().max(20_000).optional(),
  customFields: z.array(
    z.looseObject({
      id: z.string(),
      label: line,
      kind: z.enum(['text', 'hidden', 'url', 'date', 'totp']),
      value: secret,
    }),
  ),
  attachments: z.array(z.string()),
  createdAt: time,
  updatedAt: time,
  /** Set while the item is in the trash. Signed, unlike the server's own column. */
  trashedAt: time.optional(),
};

const login = z.looseObject({
  ...base,
  type: z.literal('login'),
  username: line.optional(),
  password: secret.optional(),
  passwordUpdatedAt: time.optional(),
  urls: z.array(z.string().max(2000)).max(20),
  totp: secret.optional(),
});
const note = z.looseObject({ ...base, type: z.literal('note') });
const card = z.looseObject({
  ...base,
  type: z.literal('card'),
  holder: line,
  number: z.string().regex(/^\d{8,19}$/),
  expMonth: z.number().int().min(1).max(12),
  expYear: z.number().int().min(2000).max(2099),
  cvv: z.string().max(4).optional(),
  pin: z.string().max(12).optional(),
  network: line.optional(),
});
const identity = z.looseObject({
  ...base,
  type: z.literal('identity'),
  docKind: z.enum(['aadhaar', 'pan', 'passport', 'dl', 'voter', 'other']),
  fullName: line,
  docNumber: line,
  issuedOn: date.optional(),
  expiresOn: date.optional(),
  dob: date.optional(),
  address: z.string().max(2000).optional(),
});
const apikey = z.looseObject({
  ...base,
  type: z.literal('apikey'),
  service: line,
  key: secret,
  secret: secret.optional(),
  environment: z.enum(['prod', 'staging', 'dev']).optional(),
  expiresOn: date.optional(),
});

export const itemSchema = z.discriminatedUnion('type', [login, note, card, identity, apikey]);

/** Folder names are private too, so the list of folders is an encrypted item itself. */
export const foldersSchema = z.looseObject({
  schema: z.literal(1),
  type: z.literal('_folders'),
  folders: z
    .array(z.looseObject({ id: z.string(), name: z.string().min(1).max(50), color: z.string() }))
    .max(200),
});

export const payloadSchema = z.union([itemSchema, foldersSchema]);

export type Item = z.output<typeof itemSchema>;
export type ItemType = Item['type'];
export type ItemOf<T extends ItemType> = Extract<Item, { type: T }>;
export type Folder = z.output<typeof foldersSchema>['folders'][number];
export type Payload = z.output<typeof payloadSchema>;
