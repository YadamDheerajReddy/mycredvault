import * as z from 'zod';

/** Request bodies for /api/auth and /api/setup (Doc 04 §7.1). Unknown keys are rejected. */

const b64url = (min: number, max = min) => z.string().regex(new RegExp(`^[\\w-]{${min},${max}}$`));

/** A sealed key. `chars` is the base64url length of the key plus its 16-byte tag. */
const wrappedKey = (chars: number) =>
  z
    .string()
    .regex(new RegExp(`^\\{"v":1,"alg":"xc20p","n":"[\\w-]{32}","ct":"[\\w-]{${chars}}"\\}$`));
const wrapped32 = wrappedKey(64);
const wrapped64 = wrappedKey(107);

const opaqueMessage = b64url(1, 1024);
const ticket = b64url(43);
const deviceId = b64url(22, 43);
const turnstileToken = z.string().min(1).max(2048);

/** Lowercased so that every device derives the same OPAQUE identifier. */
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

const transport = z.string().max(32);
const credential = {
  id: b64url(1, 1400),
  rawId: b64url(1, 1400),
  type: z.literal('public-key'),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
  // Browsers add to this object over time and we do not read it.
  clientExtensionResults: z.record(z.string(), z.unknown()),
};

export const attestationSchema = z.strictObject({
  ...credential,
  response: z.strictObject({
    clientDataJSON: b64url(1, 4096),
    attestationObject: b64url(1, 16_384),
    transports: z.array(transport).max(8).optional(),
    authenticatorData: b64url(1, 8192).optional(),
    publicKeyAlgorithm: z.number().int().optional(),
    publicKey: b64url(1, 4096).optional(),
  }),
});

export const assertionSchema = z.strictObject({
  ...credential,
  response: z.strictObject({
    clientDataJSON: b64url(1, 4096),
    authenticatorData: b64url(1, 8192),
    signature: b64url(1, 4096),
    userHandle: b64url(0, 128).optional(),
  }),
});

export const passkeyIdSchema = z.uuid();

const recoveryFields = { wrappedVkRecovery: wrapped32, recoveryVerifier: b64url(43) };

export const setupStatusBody = z.strictObject({ setupToken: z.string().min(1).max(256) });

export const registerStartBody = z.strictObject({
  setupToken: z.string().min(1).max(256),
  email: emailSchema,
  registrationRequest: opaqueMessage,
  turnstileToken,
});

export const registerFinishBody = z.strictObject({
  ticket,
  registrationRecord: opaqueMessage,
  wrappedVkKek: wrapped32,
  ...recoveryFields,
  signingPublicKey: b64url(43),
  wrappedSigningKey: wrapped64,
});

export const passkeyVerifyBody = z.strictObject({
  ticket,
  deviceId,
  attestation: attestationSchema,
  /** Defaults to the browser and system, which is wrong for a phone used over a QR code. */
  name: z.string().trim().min(1).max(50).optional(),
});

export const loginStartBody = z.strictObject({
  email: emailSchema,
  startLoginRequest: opaqueMessage,
  turnstileToken,
});

export const loginFinishBody = z.strictObject({
  ticket,
  /** null when the browser found the password to be wrong. */
  finishLoginRequest: opaqueMessage.nullable(),
});

export const loginVerifyBody = z.strictObject({
  preauthTicket: ticket,
  deviceId,
  assertion: assertionSchema,
});

export const unlockStartBody = z.strictObject({ startLoginRequest: opaqueMessage });
export const stepupBody = z.strictObject({ ticket, assertion: assertionSchema });
export const recoveryKeyBody = z.strictObject(recoveryFields);

// ---- A second factor without a passkey

/** 160 random bits in Base32, as RFC 4226 recommends. Made in the browser. */
const totpSecret = z.string().regex(/^[A-Z2-7]{32}$/);
const totpCode = z.string().regex(/^\d{6}$/);
export const totpEnableBody = z.strictObject({ secret: totpSecret, code: totpCode });
export const totpVerifyBody = z.strictObject({ preauthTicket: ticket, deviceId, code: totpCode });
export const backupVerifyBody = z.strictObject({
  preauthTicket: ticket,
  deviceId,
  code: z.string().min(16).max(40),
});

// ---- New master password

/** What a new master password changes. The vault key itself stays the same. */
const newPassword = { registrationRecord: opaqueMessage, wrappedVkKek: wrapped32 };
export const passwordStartBody = z.strictObject({ registrationRequest: opaqueMessage });
export const passwordChangeBody = z.strictObject({
  ticket,
  finishLoginRequest: opaqueMessage.nullable(),
  ...newPassword,
});

export const recoveryStartBody = z.strictObject({
  email: emailSchema,
  /** HKDF(Recovery Key). The server knows only its hash. */
  recoveryProof: b64url(43),
  turnstileToken,
});
export const recoveryLostBody = z.strictObject({ recoveryTicket: ticket });
export const recoveryPasswordBody = z.strictObject({
  recoveryTicket: ticket,
  registrationRequest: opaqueMessage,
  /** True to register a new passkey instead of using an old one. */
  newPasskey: z.boolean(),
});
export const recoveryFinishBody = z.strictObject({
  recoveryTicket: ticket,
  ...newPassword,
  passkeyTicket: ticket,
  passkey: z.union([assertionSchema, attestationSchema]),
});

export type RecoveryStart = {
  recoveryTicket: string;
  userId: string;
  keys: { wrappedVkRecovery: string; wrappedSigningKey: string; signingPublicKey: string };
  /** From when a new passkey may be registered. null if the owner has not asked for it. */
  passkeyResetAt: number | null;
};

/** Ways to finish a sign-in after the password. */
export type Factor = 'passkey' | 'totp' | 'backup';

/** Key material the browser needs to unlock. Useless without the password. */
export type LockedKeys = {
  wrappedVkKek: string;
  wrappedSigningKey: string;
  signingPublicKey: string;
  kdfVersion: number;
};

export type SessionInfo = {
  user: { id: string; email: string };
  /** False until the owner has proved they saved the Recovery Key. */
  recoveryKitConfirmed: boolean;
};

export type PasskeyInfo = {
  id: string;
  name: string;
  /** Synced by the passkey provider, so losing one device does not lose the passkey. */
  synced: boolean;
  createdAt: number;
  lastUsedAt: number | null;
};

export type UnlockResult = SessionInfo & { keys: LockedKeys; vaultRevision: number };

export type AttestationBody = z.output<typeof attestationSchema>;
export type AssertionBody = z.output<typeof assertionSchema>;
