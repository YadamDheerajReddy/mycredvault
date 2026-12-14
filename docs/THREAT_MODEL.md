# Threat model

The server is not trusted with the content of the vault. It stores and passes on what the browser encrypted.

```mermaid
flowchart LR
  subgraph device["The owner's device (trusted)"]
    ui[Web app] --> ring["KeyRing<br/>holds the keys in memory"]
    passkey[Passkey]
  end
  subgraph cloudflare["Cloudflare (not trusted with content)"]
    worker["Worker<br/>sign-in, limits, log"] --> d1[("D1<br/>ciphertext, log")]
    assets["Static files<br/>the web app itself"]
  end
  ring -- "ciphertext, OPAQUE messages" --> worker
  passkey -- signature --> worker
  assets -- "code (T3)" --> ui
  worker -- "5 characters of a SHA-1" --> hibp[Have I Been Pwned]
  worker -- "alert without vault content" --> mail[Resend]
  worker -- "browser check" --> turnstile[Turnstile]
  github["GitHub Actions<br/>build and deploy"] --> assets
  github --> worker
  d1 -- "weekly, encrypted with age" --> backup["Private repository"]
```

## What is protected

| Data                                                          | Where it exists readable           | Protection elsewhere                                                                |
| ------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------- |
| Items, folders, tags, vault settings, names of files          | Browser memory while unlocked      | XChaCha20-Poly1305, one key per item, padded to 512 bytes                           |
| Contents of files                                             | Browser memory while in use        | XChaCha20-Poly1305 secretstream, one key per file                                   |
| Vault key, signing key                                        | `KeyRing`, wiped on lock           | Wrapped with a key from the password, and one from the Recovery Key                 |
| Master password, Recovery Key                                 | Only while they are typed          | Never sent. OPAQUE, or a value derived from the Recovery Key                        |
| Seed of the sign-in authenticator                             | The Worker, while it checks a code | AES-256-GCM with a key that is not in the database                                  |
| Email address, times, IP addresses, countries, kind of device | The server                         | Access only for the signed-in owner. IP cut after 90 days, log deleted after a year |

Sizes and numbers of items and files, and the times of changes, are visible to the server.

## Threats

From TRD §8. "Evidence" is where it is built or tested.

| #   | Threat                             | What stops it                                                                                                                       | Left over          | Evidence                                                        |
| --- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------ | --------------------------------------------------------------- |
| T1  | The database leaks                 | Content is encrypted. Guessing the password offline also needs `OPAQUE_SERVER_SETUP`                                                | Low                | `canary` test, `pnpm demo:search`                               |
| T2  | Database and Worker secrets leak   | Guessing becomes possible. Argon2id and the strength check on the master password make it expensive                                 | Medium to low      | `vault-session.ts`, `strength.ts`                               |
| T3  | The server sends a changed app     | Only CI deploys, from a protected branch, with a limited token. Hashes of every build are published. A web app cannot rule this out | **Medium**         | `.github/workflows/deploy.yml`, GitHub releases                 |
| T4  | A fake sign-in page                | Passkeys are bound to the address                                                                                                   | Very low           | `lib/webauthn.ts`                                               |
| T5  | A password known from elsewhere    | A second factor is always needed. Breached passwords are refused                                                                    | Very low           | `auth.test.ts`                                                  |
| T6  | Injected script steals the session | CSP without inline code, Trusted Types, HttpOnly cookie, React escapes text                                                         | Low                | `security-headers.ts`, smoke test, every E2E test               |
| T7  | Another site sends requests        | `SameSite=Strict`, own header, Origin and content type are checked                                                                  | Very low           | `middleware/guards.ts`                                          |
| T8  | The server hides or restores items | A signed list of all items, checked at every unlock. Each device remembers the newest number                                        | Low                | E2E "a server that hides an item is caught", `pnpm demo:tamper` |
| T9  | Guessing the password online       | Turnstile, limits per address and account, locks of 15 to 120 minutes, email alert                                                  | Very low           | `lib/ratelimit.ts`                                              |
| T10 | An unlocked device is stolen       | Locks when idle and in the background, clipboard is cleared, devices can be signed out, Panic Lock                                  | Low to medium      | `auto-lock.ts`, E2E                                             |
| T11 | Malware on the owner's device      | Out of scope. It can read what the owner reads. A passkey stops it from signing in elsewhere later                                  | **High, accepted** | -                                                               |
| T12 | Finding out who has an account     | Unknown emails get believable OPAQUE answers, the same errors and the same locks                                                    | Very low           | `auth.test.ts`                                                  |
| T13 | Sizes give content away            | Items are padded to 512 bytes. Files are not padded: their size is visible                                                          | Low                | `padding.ts`                                                    |

## Added since the specification

| #   | Threat                                         | What stops it                                                                                                                 | Left over     |
| --- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------- |
| T14 | Someone finds the Recovery Key                 | It also takes a passkey. Without one there is a wait of 24 hours, an alert, and any sign-in with a passkey cancels it         | Low           |
| T15 | Someone keeps the owner out on purpose         | Wrong attempts can lock sign-in for up to 2 hours at a time, if the attacker knows the email. Open sessions keep working      | Low, accepted |
| T16 | A stolen session                               | It cannot open the vault: the keys are not on the server. Changing factors, deleting and exporting take a fresh passkey check | Low           |
| T17 | A dependency turns malicious                   | Exact versions, a lockfile, a day of waiting before new versions, no install scripts, weekly Dependabot, few libraries        | Low to medium |
| T18 | The database is lost                           | 7 days of D1 Time Travel, weekly encrypted backups, the owner's own exports                                                   | Low           |
| T19 | Old backups leak                               | Encrypted again with age (post-quantum). The key is offline. Private repository, deleted after 90 days                        | Low           |
| T20 | The GitHub or Cloudflare account is taken over | Leads to T2 and T3. Two-factor sign-in on both accounts is up to the owner                                                    | Medium        |

Review this file with every change to sign-in, encryption, the server's data or a connected service.
