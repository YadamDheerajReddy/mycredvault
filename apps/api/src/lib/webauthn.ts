import type { AttestationBody, AssertionBody } from '@mcv/shared/auth';
import { uuidv7 } from '@mcv/shared';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { passkeys } from '../db/schema.ts';
import { attempt, consume, issue, TTL } from './challenges.ts';
import { badPasskey } from './errors.ts';
import { client, type Ctx, deviceLabel } from './http.ts';
import { limit } from './ratelimit.ts';

// EdDSA, ES256, and RS256 because many Windows Hello devices support nothing else.
const ALGORITHMS = [-8, -7, -257];

const userPasskeys = (c: Ctx, userId: string) =>
  drizzle(c.env.DB).select().from(passkeys).where(eq(passkeys.userId, userId));

type Payload = { challenge: string };

export async function startPasskeyRegistration(
  c: Ctx,
  user: { id: string; email: string },
  /** True when the new passkey takes the place of all others. */
  replaces = false,
) {
  const existing = replaces ? [] : await userPasskeys(c, user.id);
  const options = await generateRegistrationOptions({
    rpName: 'MyCredVault',
    rpID: c.env.RP_ID,
    userID: new TextEncoder().encode(user.id),
    userName: user.email,
    userDisplayName: user.email, // phones refuse an empty one when scanning the QR code
    attestationType: 'none',
    excludeCredentials: existing.map((key) => ({ id: key.credentialId })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
    supportedAlgorithmIDs: ALGORITHMS,
  });
  const payload: Payload = { challenge: options.challenge };
  const ticket = await issue(c, 'webauthn_reg', { userId: user.id, payload, ttl: TTL.setup });
  return { ticket, options };
}

/** Checks a new passkey and returns the row to insert. */
export async function finishPasskeyRegistration(
  c: Ctx,
  ticket: string,
  attestation: AttestationBody,
) {
  const { userId, payload } = await attempt<Payload>(c, 'webauthn_reg', ticket);
  if (!userId) throw badPasskey();
  const result = await verifyRegistrationResponse({
    response: attestation,
    expectedChallenge: payload.challenge,
    expectedOrigin: c.env.APP_ORIGIN,
    expectedRPID: c.env.RP_ID,
    requireUserVerification: true,
    supportedAlgorithmIDs: ALGORITHMS,
  }).catch(() => null);
  if (!result?.verified) throw badPasskey();
  await consume(c, 'webauthn_reg', ticket);

  const { credential, credentialBackedUp, aaguid } = result.registrationInfo;
  return {
    id: uuidv7(),
    userId,
    credentialId: credential.id,
    publicKey: isoBase64URL.fromBuffer(credential.publicKey),
    signCount: credential.counter,
    transports: credential.transports ?? null,
    aaguid,
    backedUp: credentialBackedUp,
    name: deviceLabel(client(c).userAgent),
    createdAt: Date.now(),
  } satisfies typeof passkeys.$inferInsert;
}

type CheckKind = 'webauthn_auth' | 'stepup';

export async function startPasskeyCheck(c: Ctx, kind: CheckKind, userId: string) {
  const allowed = await userPasskeys(c, userId);
  const options = await generateAuthenticationOptions({
    rpID: c.env.RP_ID,
    allowCredentials: allowed.map((key) => ({
      id: key.credentialId,
      ...(key.transports && { transports: key.transports }),
    })),
    userVerification: 'required',
  });
  const payload: Payload = { challenge: options.challenge };
  const ticket = await issue(c, kind, { userId, payload, ttl: TTL.passkey });
  return { ticket, options };
}

/** Throws unless the assertion is valid. Returns the user it belongs to. */
export async function finishPasskeyCheck(
  c: Ctx,
  kind: CheckKind,
  ticket: string,
  assertion: AssertionBody,
): Promise<string> {
  const { userId, payload } = await attempt<Payload>(c, kind, ticket);
  if (!userId) throw badPasskey();
  await limit(c, 'webauthn', userId);

  const db = drizzle(c.env.DB);
  const [key] = await db
    .select()
    .from(passkeys)
    .where(and(eq(passkeys.userId, userId), eq(passkeys.credentialId, assertion.id)));
  if (!key) throw badPasskey();
  // Also rejects a signature counter that did not go up.
  const result = await verifyAuthenticationResponse({
    response: assertion,
    expectedChallenge: payload.challenge,
    expectedOrigin: c.env.APP_ORIGIN,
    expectedRPID: c.env.RP_ID,
    requireUserVerification: true,
    credential: {
      id: key.credentialId,
      publicKey: isoBase64URL.toBuffer(key.publicKey),
      counter: key.signCount,
      ...(key.transports && { transports: key.transports }),
    },
  }).catch(() => null);
  if (!result?.verified) throw badPasskey();
  await consume(c, kind, ticket);

  const { newCounter, credentialBackedUp } = result.authenticationInfo;
  await db
    .update(passkeys)
    .set({ signCount: newCounter, backedUp: credentialBackedUp, lastUsedAt: Date.now() })
    .where(eq(passkeys.id, key.id));
  return userId;
}
