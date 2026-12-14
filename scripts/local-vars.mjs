import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));

/** The private keys behind every OPAQUE login. Losing them locks out every account. */
export async function newOpaqueSetup() {
  const opaque = require('@serenity-kit/opaque');
  await opaque.ready;
  return opaque.server.createSetup();
}

export const newSetupToken = () => randomBytes(32).toString('base64url');

/** Fresh secrets for a local Worker, with Cloudflare's public Turnstile test keys. */
export async function localVars(origin) {
  return {
    APP_ORIGIN: origin,
    RP_ID: 'localhost',
    TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    TURNSTILE_SECRET: '1x0000000000000000000000000000000AA',
    OPAQUE_SERVER_SETUP: await newOpaqueSetup(),
    SETUP_TOKEN: newSetupToken(),
    TOTP_SEAL_KEY: randomBytes(32).toString('base64url'),
  };
}
