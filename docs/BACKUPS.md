# Backups

Three layers, from quick to thorough:

1. **D1 Time Travel**: Cloudflare can return the database to any minute of the last 7 days.
   `pnpm wrangler d1 time-travel info mcv-db`
2. **Weekly backup**: the private repository `mycredvault-backups` exports the database every Sunday, encrypts it with
   [age](https://age-encryption.org) and keeps it for 90 days (less once it grows past 30 MB).
3. **Your own export**: Settings → Import & export → Encrypted. The only one that also helps if you lose
   `OPAQUE_SERVER_SETUP` and the Recovery Key. It has no attachments.

## Set up the weekly backup

1. Create the token: Cloudflare dashboard → **My Profile → API Tokens → Create Token → Create Custom Token**.
   Permission: **Account, D1, Edit**. Cloudflare asks for "Edit" even to export. Account: yours.
2. Run `pnpm backup:setup` and paste the token.
3. Move `mycredvault-backup-key.txt` from your home folder to the place of your other offline secrets.

## Check a backup

Do this once now, and then about twice a year.

1. Open the private repository → **Actions → backup** → the newest run → **Artifacts**, and unpack the download.
2. Put `mycredvault-backup-key.txt` in your home folder.
3. `pnpm backup:check path/to/mycredvault-2026-12-20.sql.gz.age`

It opens the file in memory and checks every item against its hash, the newest signed list, and the size of every
attachment. Delete the key file and the download afterwards.

## Restore

A plain `wrangler d1 export` file does not restore: attachments need statements longer than the 100 KB D1 allows.
`backup:check` writes a file that does.

1. `pnpm backup:check <backup> restore.sql`
2. `pnpm wrangler d1 create mcv-restored`
3. `pnpm wrangler d1 execute mcv-restored --remote --file restore.sql`. If it says the database is not found, do step 4
   first.
4. Put the new name and id into `wrangler.toml`, and the name into `deploy.yml`. Open a pull request and merge it.
5. Sign in. The vault checks its signed list. If your device has seen a newer vault than the backup, it will report
   that something was rolled back. That is true.
6. Delete `restore.sql`, and the old database once you are sure.

The Worker secrets are not in the backup. `OPAQUE_SERVER_SETUP` must be the same as before, otherwise only the
Recovery Key opens the vault.
