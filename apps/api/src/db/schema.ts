import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * Typed view of the tables in migrations/*.sql. The SQL files are the source of truth;
 * a test checks that the two agree.
 */

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  status: text('status', { enum: ['pending', 'active', 'locked', 'deleted'] }).notNull(),
  opaqueRecord: text('opaque_record').notNull(),
  kdfVersion: integer('kdf_version').notNull().default(1),
  wrappedVkKek: text('wrapped_vk_kek').notNull(),
  wrappedVkRecovery: text('wrapped_vk_recovery').notNull(),
  recoveryVerifier: text('recovery_verifier').notNull(),
  signingPublicKey: text('signing_public_key').notNull(),
  wrappedSigningKey: text('wrapped_signing_key').notNull(),
  vaultRevision: integer('vault_revision').notNull().default(0),
  recoveryKitConfirmedAt: integer('recovery_kit_confirmed_at'),
  passwordChangedAt: integer('password_changed_at').notNull(),
  passkeyResetAt: integer('passkey_reset_at'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const passkeys = sqliteTable('passkeys', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  credentialId: text('credential_id').notNull(),
  publicKey: text('public_key').notNull(),
  signCount: integer('sign_count').notNull(),
  transports: text('transports', { mode: 'json' }).$type<string[]>(),
  aaguid: text('aaguid'),
  backedUp: integer('backed_up', { mode: 'boolean' }).notNull(),
  name: text('name').notNull(),
  prfWrappedVk: text('prf_wrapped_vk'),
  lastUsedAt: integer('last_used_at'),
  createdAt: integer('created_at').notNull(),
});

export const totpFactors = sqliteTable('totp_factors', {
  userId: text('user_id').primaryKey(),
  secretSealed: text('secret_sealed').notNull(),
  lastUsedStep: integer('last_used_step').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const backupCodes = sqliteTable('backup_codes', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  codeHash: text('code_hash').notNull(),
  usedAt: integer('used_at'),
  createdAt: integer('created_at').notNull(),
});

export const devices = sqliteTable('devices', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  fingerprintHash: text('fingerprint_hash').notNull(),
  label: text('label').notNull(),
  firstSeenAt: integer('first_seen_at').notNull(),
  lastSeenAt: integer('last_seen_at').notNull(),
});

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  deviceId: text('device_id'),
  tokenHash: text('token_hash').notNull(),
  ip: text('ip'),
  country: text('country'),
  city: text('city'),
  userAgent: text('user_agent'),
  createdAt: integer('created_at').notNull(),
  lastActiveAt: integer('last_active_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
  stepupUntil: integer('stepup_until').notNull(),
  revokedAt: integer('revoked_at'),
  revokeReason: text('revoke_reason'),
});

export const authChallenges = sqliteTable('auth_challenges', {
  id: text('id').primaryKey(),
  kind: text('kind', {
    enum: [
      'opaque_register',
      'opaque_login',
      'opaque_unlock',
      'preauth',
      'webauthn_reg',
      'webauthn_auth',
      'stepup',
      'recovery',
    ],
  }).notNull(),
  userId: text('user_id'),
  payload: text('payload').notNull(),
  ip: text('ip'),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: integer('expires_at').notNull(),
  consumedAt: integer('consumed_at'),
});

export const vaultItems = sqliteTable('vault_items', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  revision: integer('revision').notNull(),
  vaultRevision: integer('vault_revision').notNull(),
  wrappedKey: text('wrapped_key').notNull(),
  envelope: text('envelope').notNull(),
  envelopeSize: integer('envelope_size').notNull(),
  envelopeHash: text('envelope_hash').notNull(),
  deletedAt: integer('deleted_at'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const vaultItemHistory = sqliteTable('vault_item_history', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull(),
  userId: text('user_id').notNull(),
  revision: integer('revision').notNull(),
  wrappedKey: text('wrapped_key').notNull(),
  envelope: text('envelope').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const vaultManifests = sqliteTable('vault_manifests', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  vaultRevision: integer('vault_revision').notNull(),
  manifest: text('manifest').notNull(),
  signature: text('signature').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const files = sqliteTable('files', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  itemId: text('item_id'),
  wrappedKey: text('wrapped_key').notNull(),
  header: text('header').notNull(),
  metaEnvelope: text('meta_envelope').notNull(),
  chunkCount: integer('chunk_count').notNull(),
  storedBytes: integer('stored_bytes').notNull(),
  status: text('status', { enum: ['uploading', 'complete', 'deleted'] }).notNull(),
  createdAt: integer('created_at').notNull(),
});

export const fileParts = sqliteTable(
  'file_parts',
  {
    fileId: text('file_id').notNull(),
    part: integer('part').notNull(),
    data: text('data').notNull(),
  },
  (t) => [primaryKey({ columns: [t.fileId, t.part] })],
);

export const settings = sqliteTable(
  'settings',
  {
    userId: text('user_id').notNull(),
    key: text('key').notNull(),
    value: text('value', { mode: 'json' }).notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
);

export const auditEvents = sqliteTable('audit_events', {
  id: text('id').primaryKey(),
  userId: text('user_id'),
  type: text('type').notNull(),
  severity: text('severity', { enum: ['info', 'warn', 'critical'] }).notNull(),
  sessionId: text('session_id'),
  ip: text('ip'),
  country: text('country'),
  userAgent: text('user_agent'),
  detail: text('detail', { mode: 'json' }),
  createdAt: integer('created_at').notNull(),
});

export const rateLimits = sqliteTable(
  'rate_limits',
  {
    scope: text('scope').notNull(),
    subject: text('subject').notNull(),
    windowStart: integer('window_start').notNull(),
    count: integer('count').notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.subject, t.windowStart] })],
);

export const loginLocks = sqliteTable('login_locks', {
  subject: text('subject').primaryKey(),
  strikes: integer('strikes').notNull(),
  lockedUntil: integer('locked_until').notNull(),
});

export const appState = sqliteTable('app_state', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});
