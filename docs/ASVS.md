# OWASP ASVS 4.0.3, Level 2

Self-assessment from 15 December 2026, for every Level 1 and 2 requirement of the
[standard](https://github.com/OWASP/ASVS/tree/v4.0.3/4.0/en). The numbers are those of the standard. Nobody independent
has checked it.

**259 requirements: 219 met, 11 partly, 2 not met, 27 do not apply.** All that apply are addressed, with the gaps explained below.

Paths without a folder are in `apps/api/src`. "E2E" is `e2e/owner.spec.ts`.

## What is not met

| Requirement    | Gap                                                                                    | Why it stays                                                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 9.1.1          | `workers.dev` also answers over plain HTTP                                             | Only an own domain has the setting. `.dev` is on the HSTS list of every browser, so they never use HTTP. The session cookie and all changes need HTTPS |
| 9.1.2, 9.1.3   | `workers.dev` still accepts TLS 1.0 and 1.1                                            | The same. Current browsers refuse both and use TLS 1.3                                                                                                 |
| 2.1.2          | Passwords over 128 characters are not refused                                          | The server never receives the password, so a long one costs nothing                                                                                    |
| 2.6.2          | Backup codes have 80 random bits and no salt. The standard asks for 112 bits or a salt | 80 random bits are far beyond guessing, also with the database, and a code is useless without the password                                             |
| 2.8.5          | A reused code is refused and logged, but no email is sent                              | A typo by the owner looks the same. The lockout does send one                                                                                          |
| 3.3.4          | Signing out another device takes no new passkey check                                  | Signing out has to be quick in an emergency. Panic Lock does ask                                                                                       |
| 6.3.2          | Ids are UUID v7, not v4                                                                | They sort by time. They are not secret, and every query checks the owner                                                                               |
| 7.2.2, 14.5.1  | Refused requests are logged without address or detail                                  | Keeps personal data out of the log. Failed sign-ins are in the activity log in full                                                                    |
| 8.3.6          | Keys are overwritten, decrypted texts are not                                          | JavaScript cannot overwrite a string. The vault is dropped on lock                                                                                     |
| 12.2.1, 12.4.2 | Files are not checked for their type or for malware                                    | The server sees only ciphertext. The one user uploads their own files                                                                                  |

## V1 Architecture

| Requirements        | Status | Evidence                                                                                                       |
| ------------------- | ------ | -------------------------------------------------------------------------------------------------------------- |
| 1.1.1, 1.1.3, 1.1.7 | Met    | Rules in `CLAUDE.md`, checks in `ci.yml`, security limits for every feature in the specification               |
| 1.1.2, 1.1.4, 1.1.5 | Met    | `docs/THREAT_MODEL.md`, with diagram and connected services                                                    |
| 1.1.6               | Met    | One place each: `middleware/guards.ts`, `lib/ratelimit.ts`, `lib/http.ts`, `packages/crypto`                   |
| 1.2.1               | Met    | One Worker without an operating system account. Deploys use their own limited token                            |
| 1.2.2               | Met    | The database is a binding of the Worker, without a network address or password                                 |
| 1.2.3, 1.2.4        | Met    | OPAQUE plus a second factor everywhere. A code opens a session, but sensitive actions still take a passkey     |
| 1.4.1, 1.4.4, 1.4.5 | Met    | `requireSession` and `requireStepup`. Every query also filters by owner                                        |
| 1.5.1, 1.5.3, 1.5.4 | Met    | Zod schemas in `packages/shared`, run by the Worker. React escapes on output                                   |
| 1.5.2               | Met    | JSON only, checked against a schema                                                                            |
| 1.6.1, 1.6.2, 1.6.3 | Met    | Keys only in `KeyRing`. Password and Recovery Key can be replaced: they only wrap the vault key                |
| 1.6.4               | Met    | The server never trusts a value because the browser sent it. Vault keys are the owner's, not the application's |
| 1.7.1, 1.7.2        | Met    | `lib/audit.ts` into the database. Workers Logs at Cloudflare for the rest                                      |
| 1.8.1, 1.8.2        | Met    | Table "What is protected" in the threat model                                                                  |
| 1.9.1, 1.9.2        | Met    | TLS with checked certificates to Turnstile, Resend and Have I Been Pwned                                       |
| 1.10.1              | Met    | Git, protected `main`, changes only through pull requests with passing checks                                  |
| 1.11.1, 1.11.2      | Met    | Layout in `CLAUDE.md`. Multi-step flows use one-time tickets, `lib/challenges.ts`                              |
| 1.12.2, 1.14.6      | Met    | Files are opened only by the browser that decrypted them. No plugins                                           |
| 1.14.1, 1.14.5      | Met    | Cloudflare runs each Worker isolated                                                                           |
| 1.14.2              | N/A    | Nothing is installed on remote devices                                                                         |
| 1.14.3, 1.14.4      | Met    | `pnpm audit`, Dependabot, build, deploy and smoke test in the workflows                                        |

## V2 Authentication

| Requirements                             | Status  | Evidence                                                                              |
| ---------------------------------------- | ------- | ------------------------------------------------------------------------------------- |
| 2.1.1, 2.1.3, 2.1.4                      | Met     | At least 12 characters, any characters, nothing cut                                   |
| 2.1.2                                    | Partial | See above                                                                             |
| 2.1.5, 2.1.6                             | Met     | `/api/auth/password/change` proves the old password                                   |
| 2.1.7, 2.1.8, 2.1.9                      | Met     | Have I Been Pwned and a strength meter, no rules about kinds of characters            |
| 2.1.10, 2.1.11, 2.1.12                   | Met     | No expiry. Paste works. The password can be shown                                     |
| 2.2.1                                    | Met     | Turnstile, `lib/ratelimit.ts`                                                         |
| 2.2.2                                    | Met     | Email carries alerts only, never a code                                               |
| 2.2.3, 2.5.5                             | Met     | `lib/alerts.ts`, including new devices and new backup codes                           |
| 2.3.1                                    | Met     | Setup token with 256 random bits. It stops working once the owner exists              |
| 2.3.2, 2.3.3                             | Met     | Passkeys and security keys. Nothing expires                                           |
| 2.4.1, 2.4.2                             | Met     | OPAQUE with Argon2id. Each record has its own key, the server sees no password        |
| 2.4.3, 2.4.4                             | N/A     | Neither PBKDF2 nor bcrypt is used                                                     |
| 2.4.5                                    | Met     | `OPAQUE_SERVER_SETUP` is that secret and is not in the database                       |
| 2.5.1, 2.5.2, 2.5.3, 2.5.4               | Met     | The Recovery Key is made in the browser and never sent. No hints, no shared accounts  |
| 2.5.6, 2.5.7                             | Met     | `routes/recovery.ts`: Recovery Key and a passkey, or a wait of 24 hours with an alert |
| 2.6.1, 2.6.3                             | Met     | `lib/factors.ts`: random backup codes, hashed, used once                              |
| 2.6.2                                    | Partial | See above                                                                             |
| 2.7.1, 2.7.2, 2.7.3, 2.7.4, 2.7.5, 2.7.6 | N/A     | No codes by SMS, email or push                                                        |
| 2.8.1, 2.8.3, 2.8.4, 2.8.6               | Met     | 30 seconds and one step either way, each code once, can be turned off                 |
| 2.8.2                                    | Met     | `lib/seal.ts`: encrypted with a Worker secret                                         |
| 2.8.5                                    | Partial | See above                                                                             |
| 2.8.7                                    | Met     | The fingerprint only unlocks the passkey, and the password comes first                |
| 2.9.1, 2.9.2, 2.9.3                      | Met     | SimpleWebAuthn: only public keys are stored, random challenges of 32 bytes            |
| 2.10.1, 2.10.2, 2.10.3, 2.10.4           | Met     | Worker secrets, different for each purpose. gitleaks checks every commit              |

## V3 Sessions

| Requirements                      | Status  | Evidence                                                                                                  |
| --------------------------------- | ------- | --------------------------------------------------------------------------------------------------------- |
| 3.1.1, 3.2.1, 3.2.2, 3.2.3, 3.2.4 | Met     | `lib/sessions.ts`: 256 random bits in a cookie, only a hash in the database, new after each passkey check |
| 3.3.1, 3.3.2                      | Met     | Ends on the server after 15 minutes without a request, and after 12 hours in any case                     |
| 3.3.3                             | Met     | A new password ends all other sessions                                                                    |
| 3.3.4                             | Partial | See above                                                                                                 |
| 3.4.1, 3.4.2, 3.4.3, 3.4.4, 3.4.5 | Met     | `__Host-`, `Secure`, `HttpOnly`, `SameSite=Strict`, tested in `auth.test.ts`                              |
| 3.5.1                             | N/A     | No OAuth                                                                                                  |
| 3.5.2, 3.5.3                      | Met     | Random session tokens, no stateless ones                                                                  |
| 3.7.1                             | Met     | `requireStepup`: a passkey within the last 5 minutes                                                      |

## V4 Access control

| Requirements               | Status | Evidence                                                                            |
| -------------------------- | ------ | ----------------------------------------------------------------------------------- |
| 4.1.1, 4.1.2, 4.1.3, 4.1.5 | Met    | Checked in the Worker. An error ends the request                                    |
| 4.2.1                      | Met    | Every query filters by the owner of the session                                     |
| 4.2.2                      | Met    | `csrf` and `contentType` in `middleware/guards.ts`. Turnstile on open routes        |
| 4.3.1                      | N/A    | There is no administration page. Access to Cloudflare and GitHub is up to the owner |
| 4.3.2                      | Met    | Only built files are served                                                         |
| 4.3.3                      | Met    | `requireStepup`                                                                     |

## V5 Validation and encoding

| Requirements                             | Status | Evidence                                                                              |
| ---------------------------------------- | ------ | ------------------------------------------------------------------------------------- |
| 5.1.1, 5.1.2, 5.1.3, 5.1.4               | Met    | Strict Zod objects refuse unknown fields. Tested for every route                      |
| 5.1.5                                    | Met    | No redirects to given addresses. Websites of items open only over http and https      |
| 5.2.1, 5.2.2, 5.2.4, 5.2.5, 5.2.7, 5.2.8 | Met    | Text is never turned into HTML. ESLint bans `eval` and HTML sinks. No preview for SVG |
| 5.2.3                                    | Met    | Alerts are sent as JSON to a fixed address, with device names from a fixed list       |
| 5.2.6                                    | Met    | The Worker calls three fixed hosts                                                    |
| 5.3.1, 5.3.2, 5.3.3, 5.3.6               | Met    | React, `JSON.parse`, UTF-8 everywhere                                                 |
| 5.3.4, 5.3.5                             | Met    | Drizzle with parameters                                                               |
| 5.3.7, 5.3.8, 5.3.9, 5.3.10              | N/A    | No LDAP, system commands, file includes or XML                                        |
| 5.4.1, 5.4.2, 5.4.3                      | N/A    | JavaScript. The native code is libsodium and the OPAQUE library                       |
| 5.5.1, 5.5.3, 5.5.4                      | Met    | Envelopes are authenticated, JSON is checked after `JSON.parse`                       |
| 5.5.2                                    | N/A    | No XML                                                                                |

## V6 Cryptography

| Requirements               | Status  | Evidence                                                                                  |
| -------------------------- | ------- | ----------------------------------------------------------------------------------------- |
| 6.1.1, 6.1.2, 6.1.3        | Met     | Everything in the vault is encrypted in the browser                                       |
| 6.2.1, 6.2.2, 6.2.3, 6.2.5 | Met     | XChaCha20-Poly1305, Argon2id, Ed25519 from libsodium. One error for every failure         |
| 6.2.4                      | Met     | Version and algorithm are in each envelope                                                |
| 6.2.6                      | Met     | Random nonces of 192 bits                                                                 |
| 6.3.1                      | Met     | `crypto.getRandomValues`. ESLint bans `Math.random`                                       |
| 6.3.2                      | Partial | See above                                                                                 |
| 6.4.1                      | Met     | Cloudflare secrets, with an offline copy                                                  |
| 6.4.2                      | Met     | `KeyRing` never hands out a key. A browser has no stronger isolation for these algorithms |

## V7 Errors and logging

| Requirements        | Status  | Evidence                                                                 |
| ------------------- | ------- | ------------------------------------------------------------------------ |
| 7.1.1, 7.1.2        | Met     | `lib/audit.ts` takes no secrets. Workers Logs get the kind of error only |
| 7.1.3, 7.1.4, 7.2.1 | Met     | Activity log with time, address, country and device                      |
| 7.2.2               | Partial | See above                                                                |
| 7.3.1, 7.3.3, 7.3.4 | Met     | Stored as data and shown as text, read-only for the owner, times in UTC  |
| 7.4.1, 7.4.2, 7.4.3 | Met     | `onError` in `app.ts`                                                    |

## V8 Data protection

| Requirements        | Status  | Evidence                                                                                               |
| ------------------- | ------- | ------------------------------------------------------------------------------------------------------ |
| 8.1.1, 8.1.2, 8.2.1 | Met     | `Cache-Control: no-store` on every API answer                                                          |
| 8.1.3               | Met     | Strict schemas                                                                                         |
| 8.1.4               | Met     | `lib/ratelimit.ts`, with an alert after a lockout                                                      |
| 8.2.2               | Met     | The browser keeps the email address, a device id, the theme and the newest vault number. Last E2E test |
| 8.2.3               | Met     | Locking drops the vault from memory and from the page                                                  |
| 8.3.1               | Met     | Only ids in addresses. The setup token is in the fragment                                              |
| 8.3.2, 8.3.3        | Met     | Export, "Delete all data", and "What the server knows" on `/security`                                  |
| 8.3.4, 8.3.8        | Met     | Threat model, `jobs.ts`: IP addresses for 90 days, the log for a year                                  |
| 8.3.5               | Met     | Exports, imports and sign-ins are logged. Which item was read is known only to the browser             |
| 8.3.6               | Partial | See above                                                                                              |
| 8.3.7               | Met     | See V6                                                                                                 |

## V9 Communication

| Requirements        | Status  | Evidence                                                      |
| ------------------- | ------- | ------------------------------------------------------------- |
| 9.1.1               | Partial | See above                                                     |
| 9.1.2, 9.1.3        | Not met | See above                                                     |
| 9.2.1, 9.2.2, 9.2.3 | Met     | Every call of the Worker uses HTTPS with checked certificates |
| 9.2.4               | Met     | Cloudflare manages the certificates                           |

## V10 Malicious code

| Requirements   | Status | Evidence                                                                                     |
| -------------- | ------ | -------------------------------------------------------------------------------------------- |
| 10.2.1, 10.2.2 | Met    | `connect-src 'self'`. The browser asks for no camera, microphone or location                 |
| 10.3.1, 10.3.2 | Met    | The app comes from its own address only. Turnstile's script is the one exception, in the CSP |
| 10.3.3         | N/A    | No DNS entries of our own                                                                    |

## V11 Business logic

| Requirements           | Status | Evidence                                                                                                                  |
| ---------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------- |
| 11.1.1, 11.1.2         | Met    | Tickets with a purpose and an end, `lib/challenges.ts`                                                                    |
| 11.1.3, 11.1.4, 11.1.5 | Met    | 300 requests a minute, limits for items, files and storage                                                                |
| 11.1.6                 | Met    | Changes carry the revision they are based on and are saved all or nothing. Tickets and codes are used up in one statement |
| 11.1.7, 11.1.8         | Met    | Activity log, email alerts that can be turned off, tamper alarm                                                           |

## V12 Files

| Requirements                           | Status  | Evidence                                                                                  |
| -------------------------------------- | ------- | ----------------------------------------------------------------------------------------- |
| 12.1.1, 12.1.3                         | Met     | 25 MB a file, about 250 MB in total, `routes/files.ts`                                    |
| 12.1.2                                 | N/A     | Nothing is unpacked                                                                       |
| 12.2.1, 12.4.2                         | Partial | See above                                                                                 |
| 12.3.1, 12.3.2, 12.3.3, 12.3.4, 12.3.5 | Met     | File names are encrypted. The server uses ids                                             |
| 12.3.6                                 | Met     | Dependencies come from the lockfile, nothing from a CDN                                   |
| 12.4.1, 12.5.2                         | Met     | Stored as text in the database, answered as `text/plain` with `nosniff` and as a download |
| 12.5.1                                 | Met     | Only `apps/web/dist` is served                                                            |
| 12.6.1                                 | Met     | Three fixed hosts in the code                                                             |

## V13 API

| Requirements                   | Status | Evidence                                                                 |
| ------------------------------ | ------ | ------------------------------------------------------------------------ |
| 13.1.1, 13.1.3, 13.1.4         | Met    | One parser, no secrets in addresses, checks for the route and the record |
| 13.1.5, 13.2.5                 | Met    | `contentType` in `middleware/guards.ts`, answers 415                     |
| 13.2.1, 13.2.2, 13.2.3         | Met    | Own methods for each route, Zod, `csrf`                                  |
| 13.2.6                         | Met    | TLS. The vault is also encrypted and signed                              |
| 13.3.1, 13.3.2, 13.4.1, 13.4.2 | N/A    | No SOAP or GraphQL                                                       |

## V14 Configuration

| Requirements                           | Status  | Evidence                                                                             |
| -------------------------------------- | ------- | ------------------------------------------------------------------------------------ |
| 14.1.1, 14.1.4                         | Met     | `deploy.yml`, migrations, `docs/BACKUPS.md`                                          |
| 14.1.2                                 | N/A     | No native code is built here                                                         |
| 14.1.3                                 | Met     | `wrangler.toml`: one address, no previews                                            |
| 14.2.1, 14.2.2, 14.2.4                 | Met     | Dependabot, `pnpm audit`, no unused packages, exact versions from npm                |
| 14.2.3                                 | N/A     | Fonts and libraries are our own files                                                |
| 14.2.5                                 | Met     | `sbom.cdx.json` with every release                                                   |
| 14.2.6                                 | Met     | The CSP limits what any library can load or call                                     |
| 14.3.2, 14.3.3                         | Met     | Production build without source maps. No version numbers in answers                  |
| 14.4.1, 14.4.2                         | Met     | Content types and `Content-Disposition` on API answers, `middleware/headers.ts`      |
| 14.4.3, 14.4.4, 14.4.5, 14.4.6, 14.4.7 | Met     | `security-headers.ts`, checked after every deploy. Mozilla Observatory: A+, 12 of 12 |
| 14.5.1                                 | Partial | See above                                                                            |
| 14.5.2                                 | Met     | `Origin` only protects against other websites. It never replaces the session         |
| 14.5.3                                 | Met     | No CORS headers, so no other site can read an answer                                 |
| 14.5.4                                 | Met     | Only Cloudflare sets `CF-Connecting-IP`. It cannot be sent by a visitor              |
