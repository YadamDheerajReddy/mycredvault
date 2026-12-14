import type { Session } from './lib/sessions.ts';

/** Bindings declared in wrangler.toml, plus the Worker secrets. */
export interface Bindings {
  ASSETS: Fetcher;
  DB: D1Database;
  /** The only origin allowed to call the API, e.g. https://example.workers.dev */
  APP_ORIGIN: string;
  /** WebAuthn relying party: the hostname of APP_ORIGIN. */
  RP_ID: string;
  TURNSTILE_SITE_KEY: string;
  // Secrets
  TURNSTILE_SECRET: string;
  OPAQUE_SERVER_SETUP: string;
  /** Only needed until the owner exists. */
  SETUP_TOKEN?: string;
  /** 32 bytes, base64url. Seals the seed of the sign-in authenticator. Off without it. */
  TOTP_SEAL_KEY?: string;
  /** Security alerts by email. Off without it. */
  RESEND_API_KEY?: string;
  /** Where alerts go, if not to the owner's sign-in address. */
  ALERT_EMAIL?: string;
}

export type AppEnv = { Bindings: Bindings; Variables: { session: Session } };
