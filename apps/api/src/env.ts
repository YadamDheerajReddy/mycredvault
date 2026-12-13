/** Bindings declared in wrangler.toml. */
export interface Bindings {
  ASSETS: Fetcher;
  DB: D1Database;
}

export type AppEnv = { Bindings: Bindings };
