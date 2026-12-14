# MyCredVault

A zero-knowledge personal vault. Everything is encrypted in the browser; the server stores only ciphertext.
React SPA and Hono API on one Cloudflare Worker, with D1 for storage.

**Status:** Phase 5 (authenticator codes, attachments, history, recovery, sessions, activity log, import and export). Next: hardening.
What is left out on purpose is in [docs/BACKLOG.md](docs/BACKLOG.md).

## Run it

Needs Node 24.7+, pnpm 12 and [gitleaks](https://github.com/gitleaks/gitleaks).

```
pnpm install
pnpm preview   # production build on http://localhost:8787, with the real security headers
pnpm dev       # hot reload on http://localhost:5173, without the security headers
```

Both create a local database and print a setup link. With `pnpm dev`, change its port to 5173.
To start over, delete `.wrangler/state` and `.dev.vars`.

| Command                            | Purpose                                                                                 |
| ---------------------------------- | --------------------------------------------------------------------------------------- |
| `pnpm lint` / `pnpm typecheck`     | Static checks                                                                           |
| `pnpm test` / `pnpm test:api`      | Unit tests with 95% coverage gate / Worker tests                                        |
| `pnpm test:e2e`                    | The whole owner journey in a browser. First run `pnpm exec playwright install chromium` |
| `pnpm bench`                       | Encryption speed, limit 1 ms per item                                                   |
| `pnpm size`                        | 250 KB gzipped budget for initial JS                                                    |
| `pnpm smoke http://localhost:8787` | Check a running deployment                                                              |

Two features need extra secrets: the authenticator app as a second factor (`TOTP_SEAL_KEY`) and email alerts (a free
[Resend](https://resend.com) key). `pnpm secrets:extra` sets them up. Without them, the features are hidden.

Pushing to `main` runs CI, applies D1 migrations, deploys, smoke-tests production and publishes the build hashes.
