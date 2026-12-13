import { ApiFault } from './errors.ts';
import { client, type Ctx } from './http.ts';

/** Throws unless Cloudflare confirms the token. Also fails if Cloudflare is down. */
export async function requireTurnstile(c: Ctx, token: string): Promise<void> {
  const passed = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      secret: c.env.TURNSTILE_SECRET,
      response: token,
      remoteip: client(c).ip ?? undefined,
    }),
  })
    .then((res) => res.json<{ success?: unknown }>())
    .then((result) => result.success === true)
    .catch(() => false);
  if (!passed) throw new ApiFault('UNAUTHORIZED', 403, "We couldn't verify this browser.");
}
