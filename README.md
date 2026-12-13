# MyCredVault

A zero-knowledge personal vault. Everything is encrypted in the browser; the server stores only ciphertext.
React SPA and Hono API on one Cloudflare Worker, with D1 for storage.

**Status:** Phase 1 (encryption core, not yet used by the app). There is no vault yet, so do not store real data.

## Run it

Needs Node 24.7+, pnpm 12 and [gitleaks](https://github.com/gitleaks/gitleaks).

```
pnpm install
pnpm preview   # production build on http://localhost:8787, with the real security headers
pnpm dev       # hot reload on http://localhost:5173, without the security headers
```

| Command                            | Purpose                                          |
| ---------------------------------- | ------------------------------------------------ |
| `pnpm lint` / `pnpm typecheck`     | Static checks                                    |
| `pnpm test` / `pnpm test:api`      | Unit tests with 95% coverage gate / Worker tests |
| `pnpm bench`                       | Encryption speed, limit 1 ms per item            |
| `pnpm size`                        | 250 KB gzipped budget for initial JS             |
| `pnpm smoke http://localhost:8787` | Check a running deployment                       |

Pushing to `main` runs CI, applies D1 migrations, deploys, smoke-tests production and publishes the build hashes.
