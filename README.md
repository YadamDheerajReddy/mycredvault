# MyCredVault

A zero-knowledge personal vault. Everything is encrypted in the browser; the server stores only ciphertext.
React SPA and Hono API on one Cloudflare Worker, with D1 for storage.

**Status:** complete. What is left out on purpose is in [docs/BACKLOG.md](docs/BACKLOG.md).

## How it works

```mermaid
flowchart LR
  you["Your device<br/>encrypts everything"] -- "scrambled bytes, signed" --> worker["Cloudflare Worker<br/>sign-in without seeing the password"]
  worker --> db[("D1 database<br/>scrambled bytes")]
```

The master password never leaves the browser (OPAQUE), and signing in also takes a passkey. Each item has its own key
(XChaCha20-Poly1305). The list of items is signed, so a server that hides or restores one is caught.

| Read                                 | About                                            |
| ------------------------------------ | ------------------------------------------------ |
| [Threat model](docs/THREAT_MODEL.md) | What this protects from, and what it does not    |
| [ASVS](docs/ASVS.md)                 | OWASP checklist, Level 2, with evidence and gaps |
| [Backups](docs/BACKUPS.md)           | Weekly encrypted backup, and how to restore one  |
| [Demo](docs/DEMO.md)                 | A vault with invented data on your computer      |
| [Decisions](docs/DECISIONS.md)       | Where the code differs from its specification    |
| [SECURITY.md](SECURITY.md)           | How to report a vulnerability                    |

## Run it

Needs Node 24.7+, pnpm 12 and [gitleaks](https://github.com/gitleaks/gitleaks).

```
pnpm install
pnpm preview   # production build on http://localhost:8787, with the real security headers
pnpm dev       # hot reload on http://localhost:5173, without the security headers
```

Both create a local database and print a setup link. With `pnpm dev`, change its port to 5173.
To start over, delete `.wrangler/state` and `.dev.vars`.

| Command                                   | Purpose                                                                                 |
| ----------------------------------------- | --------------------------------------------------------------------------------------- |
| `pnpm lint` / `pnpm typecheck`            | Static checks                                                                           |
| `pnpm test` / `pnpm test:api`             | Unit tests with 95% coverage gate / Worker tests                                        |
| `pnpm test:e2e`                           | The whole owner journey in a browser. First run `pnpm exec playwright install chromium` |
| `pnpm bench`                              | Encryption speed, limit 1 ms per item                                                   |
| `pnpm size`                               | 250 KB gzipped budget for initial JS                                                    |
| `pnpm demo`                               | A local vault to show to others, see [docs/DEMO.md](docs/DEMO.md)                       |
| `pnpm backup:setup` / `pnpm backup:check` | Weekly backup, see [docs/BACKUPS.md](docs/BACKUPS.md)                                   |
| `pnpm smoke http://localhost:8787`        | Check a running deployment                                                              |

Two features need extra secrets: the authenticator app as a second factor (`TOTP_SEAL_KEY`) and email alerts (a free
[Resend](https://resend.com) key). `pnpm secrets:extra` sets them up. Without them, the features are hidden.

Pushing to `main` runs CI, applies D1 migrations, deploys, smoke-tests production and publishes the build hashes.
