# MyCredVault

Zero-knowledge personal vault. The specs are the six PDFs in `docs/` (local only: confidential, never commit them). Order of authority:
TRD → Backend Schema → App Flow → UI/UX Brief → PRD → Implementation Plan.
Work one phase at a time. Approved departures from the specs are in `docs/DECISIONS.md`.

## Rules (Doc 06 §11)

1. Never invent cryptography. Use only libsodium, serenity-kit OPAQUE and SimpleWebAuthn as the TRD specifies.
2. No vault data may be stored, logged or sent in plaintext. Every new field goes inside the encrypted payload.
3. No `dangerouslySetInnerHTML`, no `eval`, no inline scripts or styles, no third-party requests from the browser.
4. Every API route: Zod validation, auth middleware, rate limiting where relevant, uniform errors.
5. Write tests with every feature. `packages/crypto` keeps at least 95% coverage.
6. Check current docs for a library before using its API. Pin exact versions.
7. Keys live only in `KeyRing`: never in React state, localStorage, sessionStorage or logs.
8. Unsure about a security decision: stop and ask.

## Layout

- `apps/web`: React SPA. `apps/api`: Hono Worker. `packages/shared`: types and constants for both.
- `packages/crypto`: all encryption. The app uses it through `KeyRing`. `test/fixtures/v1.json` freezes the format: never regenerate it.
- `apps/web/src/features/auth/vault-session.ts` is the only code that touches keys in the app. Screens call it and never receive a key.
- `apps/api/src/generated` comes from `scripts/build-opaque.mjs` (runs on install). Production `OPAQUE_SERVER_SETUP` must never change.
- Security headers are defined once, in `packages/shared/src/security-headers.ts`.

## Before finishing a change

`pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm test:api && pnpm size && pnpm test:e2e`
