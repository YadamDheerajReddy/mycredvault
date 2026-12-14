import { Hono } from 'hono';
import type { AppEnv } from '../env.ts';
import { ApiFault, invalid, signedOut } from '../lib/errors.ts';
import { limit, limitIp } from '../lib/ratelimit.ts';
import { loadSession } from '../lib/sessions.ts';
import { ownerExists } from './setup.ts';

export const tools = new Hono<AppEnv>()
  // Have I Been Pwned lookup. Only the first 5 characters of the password's SHA-1
  // arrive here; the browser does the comparison. Open without a session during setup.
  // A signed-in owner may check a whole vault, so the limit is higher.
  .get('/pwned/:prefix', async (c) => {
    const prefix = c.req.param('prefix');
    if (!/^[0-9A-F]{5}$/.test(prefix)) throw invalid();
    const session = await loadSession(c);
    if (session) await limit(c, 'pwned', session.id);
    else {
      await limitIp(c, 'pwned_ip');
      if (await ownerExists(c)) throw signedOut();
    }
    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { 'Add-Padding': 'true', 'User-Agent': 'password-vault' },
    });
    if (!res.ok) throw new ApiFault('INTERNAL', 502, 'The breach check is unavailable.');
    return c.text(await res.text());
  });
