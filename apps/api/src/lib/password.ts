import type { SessionInfo, UnlockResult } from '@mcv/shared/auth';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { users } from '../db/schema.ts';
import { ready, server } from '../generated/opaque.js';
import { invalid } from './errors.ts';
import type { Ctx } from './http.ts';

/** The server's side of OPAQUE, and what an unlocked browser needs. */

export type User = typeof users.$inferSelect;

export const sessionInfo = (user: User): SessionInfo => ({
  user: { id: user.id, email: user.email },
  recoveryKitConfirmed: user.recoveryKitConfirmedAt !== null,
});

export const unlockResult = (user: User): UnlockResult => ({
  ...sessionInfo(user),
  keys: {
    wrappedVkKek: user.wrappedVkKek,
    wrappedSigningKey: user.wrappedSigningKey,
    signingPublicKey: user.signingPublicKey,
    kdfVersion: user.kdfVersion,
  },
  vaultRevision: user.vaultRevision,
});

export async function activeUser(c: Ctx, where: { email: string } | { id: string }) {
  const match = 'id' in where ? eq(users.id, where.id) : eq(users.email, where.email);
  const [user] = await drizzle(c.env.DB)
    .select()
    .from(users)
    .where(and(match, eq(users.status, 'active')));
  return user;
}

/** For an unknown email OPAQUE answers with a fake record that looks the same. */
export async function startOpaque(c: Ctx, email: string, record: string | null, request: string) {
  await ready;
  try {
    return server.startLogin({
      serverSetup: c.env.OPAQUE_SERVER_SETUP,
      userIdentifier: email,
      registrationRecord: record,
      startLoginRequest: request,
    });
  } catch {
    throw invalid();
  }
}

export async function passwordProved(state: string, request: string | null): Promise<boolean> {
  if (request === null) return false;
  await ready;
  try {
    server.finishLogin({ serverLoginState: state, finishLoginRequest: request });
    return true;
  } catch {
    return false;
  }
}

/** The answer a browser needs to register a new password. */
export async function registerPassword(c: Ctx, email: string, request: string): Promise<string> {
  await ready;
  try {
    return server.createRegistrationResponse({
      serverSetup: c.env.OPAQUE_SERVER_SETUP,
      userIdentifier: email,
      registrationRequest: request,
    }).registrationResponse;
  } catch {
    throw invalid();
  }
}
