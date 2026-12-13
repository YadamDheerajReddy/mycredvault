import { Hono } from 'hono';
import type { AppEnv } from '../env.ts';
import { ApiFault, invalid, signedOut } from '../lib/errors.ts';
import { limitIp } from '../lib/ratelimit.ts';
import { loadSession } from '../lib/sessions.ts';
import { ownerExists } from './setup.ts';

export const tools = new Hono<AppEnv>()
  // Have I Been Pwned lookup. Only the first 5 characters of the password's SHA-1
  // arrive here; the browser does the comparison. Open without a session during setup.
  .get('/pwned/:prefix', async (c) => {
    await limitIp(c, 'pwned_ip');
    const prefix = c.req.param('prefix');
    if (!/^[0-9A-F]{5}$/.test(prefix)) throw invalid();
    if (!(await loadSession(c)) && (await ownerExists(c))) throw signedOut();
    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { 'Add-Padding': 'true', 'User-Agent': 'password-vault' },
    });
    if (!res.ok) throw new ApiFault('INTERNAL', 502, 'The breach check is unavailable.');
    return c.text(await res.text());
  });
