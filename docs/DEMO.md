# Demo

Never show the real vault. `pnpm demo` runs the same app on your computer, with its own database and invented data.

## Prepare, once

```
pnpm build
pnpm demo
```

1. Open the printed setup link. Use an invented email, and a password you can type under pressure.
2. Settings → Import & export → import `.wrangler/demo-vault.json`.
3. Add a second passkey, then sign in from a private window too, so Panic Lock has something to sign out.
4. Keep a second terminal open in the project folder.

`pnpm demo:reset` starts over.

## Five minutes

| Time | Show                                                                                                       |
| ---- | ---------------------------------------------------------------------------------------------------------- |
| 0:00 | "Your secrets are scattered, and every service you store them in can read them."                           |
| 0:30 | The `/security` page of the live site: the path of a password, and what the server knows                   |
| 1:00 | Sign in with password and fingerprint                                                                      |
| 1:30 | Ctrl+K, "github", copy the password, watch the countdown clear it                                          |
| 2:00 | X-Ray Mode on an item. Then in the terminal: `pnpm demo:search github` finds nothing in the whole database |
| 2:45 | Security Score: check for breaches, open "Old forum", generate a new password, the score goes up           |
| 3:30 | `pnpm demo:tamper`, reload, unlock: the red alarm. Then `pnpm demo:repair` and reload                      |
| 4:00 | Security → Devices → Panic Lock: the private window is signed out within 20 seconds                        |
| 4:30 | The table of threats on `/security`, and the numbers below                                                 |

Numbers: run `pnpm test` and `pnpm test:api` for the current ones. Mozilla Observatory: A+, 12 of 12 tests.

## Before the day

- Rehearse three times, with a clock.
- Record the whole demo as a 2-minute video (Windows: Win+Alt+R in the browser). Keep it on the laptop, not online.
- The breach check, Turnstile and `/security` need the internet. Everything else in the demo runs offline once you are
  signed in.
