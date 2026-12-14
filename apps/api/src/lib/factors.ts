import { uuidv7 } from '@mcv/shared';
import type { Factor } from '@mcv/shared/auth';
import { and, eq, isNull, lt } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { TOTP } from 'otpauth';
import { backupCodes, totpFactors } from '../db/schema.ts';
import type { Ctx } from './http.ts';
import { seal, unseal } from './seal.ts';
import { sha256 } from './tokens.ts';

/** Second factors for a day without a passkey: an authenticator app and backup codes. */

const CODES = 10;
/** No I, L, O or U, like the Recovery Key. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Codes from 30 seconds before and after are fine: clocks differ. */
const check = (secret: string, token: string, afterCounter: number) => {
  const delta = TOTP.validate({ secret, token, window: 1, afterCounter });
  return delta === null ? null : TOTP.counter() + delta;
};

/** Returns null if the code does not match the new seed. */
export async function enableTotp(c: Ctx, sealKey: string, userId: string, body: TotpBody) {
  const step = check(body.secret, body.code, -1);
  if (step === null) return null;
  const secretSealed = await seal(sealKey, userId, body.secret);
  const values = { secretSealed, lastUsedStep: step, createdAt: Date.now() };
  const { codes, statements } = await newBackupCodes(c, userId);
  return {
    codes,
    statements: [
      drizzle(c.env.DB)
        .insert(totpFactors)
        .values({ userId, ...values })
        .onConflictDoUpdate({ target: totpFactors.userId, set: values }),
      ...statements,
    ] as const,
  };
}
type TotpBody = { secret: string; code: string };

/** Each code works once, even if two requests bring it at the same time. */
export async function takeTotp(c: Ctx, userId: string, code: string): Promise<boolean> {
  const db = drizzle(c.env.DB);
  const [factor] = await db.select().from(totpFactors).where(eq(totpFactors.userId, userId));
  if (!factor || !c.env.TOTP_SEAL_KEY) return false;
  const secret = await unseal(c.env.TOTP_SEAL_KEY, userId, factor.secretSealed);
  const step = check(secret, code, factor.lastUsedStep);
  if (step === null) return false;
  const used = await db
    .update(totpFactors)
    .set({ lastUsedStep: step })
    .where(and(eq(totpFactors.userId, userId), lt(totpFactors.lastUsedStep, step)))
    .returning({ step: totpFactors.lastUsedStep });
  return used.length === 1;
}

/** Ten new codes of 80 random bits. They replace the old ones. */
export async function newBackupCodes(c: Ctx, userId: string) {
  const db = drizzle(c.env.DB);
  const now = Date.now();
  const codes = Array.from({ length: CODES }, () =>
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => ALPHABET[byte & 31])
      .join('')
      .replace(/(.{4})(?=.)/g, '$1-'),
  );
  const rows = await Promise.all(
    codes.map(async (code) => ({
      id: uuidv7(now),
      userId,
      codeHash: await hashCode(code),
      createdAt: now,
    })),
  );
  return {
    codes,
    statements: [
      db.delete(backupCodes).where(eq(backupCodes.userId, userId)),
      db.insert(backupCodes).values(rows),
    ] as const,
  };
}

/** Forgives lower case, spaces and the usual look-alikes. */
const hashCode = (code: string) =>
  sha256(
    code
      .toUpperCase()
      .replace(/[^0-9A-Z]/g, '')
      .replace(/O/g, '0')
      .replace(/[IL]/g, '1'),
  );

export async function takeBackupCode(c: Ctx, userId: string, code: string): Promise<boolean> {
  const used = await drizzle(c.env.DB)
    .update(backupCodes)
    .set({ usedAt: Date.now() })
    .where(
      and(
        eq(backupCodes.userId, userId),
        eq(backupCodes.codeHash, await hashCode(code)),
        isNull(backupCodes.usedAt),
      ),
    )
    .returning({ id: backupCodes.id });
  return used.length === 1;
}

export async function totpStatus(c: Ctx, userId: string) {
  if (!c.env.TOTP_SEAL_KEY) return null;
  const db = drizzle(c.env.DB);
  const [factors, codes] = await db.batch([
    db.select().from(totpFactors).where(eq(totpFactors.userId, userId)),
    db
      .select({ id: backupCodes.id })
      .from(backupCodes)
      .where(and(eq(backupCodes.userId, userId), isNull(backupCodes.usedAt))),
  ]);
  return { on: factors.length > 0, backupCodesLeft: codes.length };
}

export async function factorsOf(c: Ctx, userId: string): Promise<Factor[]> {
  const status = await totpStatus(c, userId);
  return [
    'passkey',
    ...(status?.on ? (['totp'] as const) : []),
    ...(status?.backupCodesLeft ? (['backup'] as const) : []),
  ];
}

export const removeTotp = (c: Ctx, userId: string) => {
  const db = drizzle(c.env.DB);
  return [
    db.delete(totpFactors).where(eq(totpFactors.userId, userId)),
    db.delete(backupCodes).where(eq(backupCodes.userId, userId)),
  ] as const;
};
