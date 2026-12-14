# Backlog

Every P0 and P1 item of the PRD is built. What was left out on purpose, and why:

| What                                       | Spec           | Why later                                                                                                     |
| ------------------------------------------ | -------------- | ------------------------------------------------------------------------------------------------------------- |
| Unlock with a passkey alone (WebAuthn PRF) | PRD, P2        | Needs a second way to wrap the vault key. Not all browsers and passkeys support it.                           |
| Reminders for expiring cards and documents | PRD, P2        | The "Expiring" list shows them. Reminders by email would tell the server about the vault.                     |
| Browser extension, offline unlock          | PRD, P2        | Own projects.                                                                                                 |
| 500 MB of attachments                      | PRD VLT-7      | About 250 MB fit into the free database. More needs R2, which asks for a payment method.                      |
| Missing two-step sign-in per website       | PRD TL-2       | Needs a list of sites that offer it, kept up to date.                                                         |
| Filter for the activity log                | UI brief §5.10 | The log of one owner is short.                                                                                |
| Date format setting                        | App flow       | Dates follow one unambiguous format (14 Dec 2026).                                                            |
| Yearly reminder to check the Recovery Key  | App flow       | The Security page shows when it was saved.                                                                    |
| Attachments in exports                     | -              | 250 MB do not fit into one encrypted JSON file. They can be downloaded one by one.                            |
| Own domain                                 | TRD §6.1       | Costs money. `workers.dev` also answers over HTTP and old TLS versions. Browsers never use either for `.dev`. |
| Padding for files                          | TRD T13        | The server sees their size. Padding would use up the free storage.                                            |
