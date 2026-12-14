import { assertionSchema, loginStartBody } from '@mcv/shared/auth';
import type { Bindings } from './env.ts';
import { ready, server } from './generated/opaque.js';
import { cleanUp } from './lib/challenges.ts';
import type { Ctx } from './lib/http.ts';
import { countGuess, limitIp, resetGuesses } from './lib/ratelimit.ts';
import { loadSession } from './lib/sessions.ts';

/** The Ristretto base point: a public constant that OPAQUE accepts as a request. */
const ANY_POINT = '4vKuCmq8TnGohKlhxQBRX1jjC2qlgt2NtqZZReCNLXY';

/** A database that is always empty. The real one is out of reach during start-up. */
const statement = { bind: () => statement, all: empty, run: empty, raw: () => Promise.resolve([]) };
const emptyDb = {
  prepare: () => statement,
  batch: (list: unknown[]) => Promise.all(list.map(empty)),
} as unknown as D1Database;
function empty() {
  return Promise.resolve({ results: [] });
}

/**
 * Runs the sign-in code once while the Worker starts, and throws the results away.
 *
 * The first run of any code is several times slower than the next, and a vault with
 * one owner mostly sees first runs. Start-up has its own time limit of a second;
 * requests have 10 ms. Workers forbid random numbers and responses here, so the
 * steps that need them stay cold.
 */
export async function warmUp(opaqueSetup: string): Promise<void> {
  await ready;
  server.createRegistrationResponse({
    serverSetup: opaqueSetup,
    userIdentifier: 'warm-up',
    registrationRequest: ANY_POINT,
  });
  loginStartBody.safeParse({ email: 'a@example.com', startLoginRequest: 'a', turnstileToken: 'a' });
  assertionSchema.safeParse({});

  const c = {
    env: { DB: emptyDb } as Bindings,
    req: {
      raw: { headers: new Headers({ Cookie: '__Host-mcv_s=warm-up' }) },
      header: () => undefined,
    },
  } as unknown as Ctx;
  await limitIp(c, 'login_ip');
  await countGuess(c, 'warm-up');
  await cleanUp(emptyDb);
  await resetGuesses(c, 'warm-up');
  await loadSession(c);
}
