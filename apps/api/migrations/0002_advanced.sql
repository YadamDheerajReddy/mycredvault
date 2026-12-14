-- Phase 5: replacing lost passkeys, and attachments.

-- Set when the owner reports that all passkeys are lost. From this time on, for a
-- week, the Recovery Key may register a new one. Any sign-in with a passkey clears it.
ALTER TABLE users ADD COLUMN passkey_reset_at INTEGER;

-- Encrypted file contents. D1 instead of R2, see docs/DECISIONS.md.
CREATE TABLE file_parts (
  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  part    INTEGER NOT NULL,                             -- 0, 1, 2...
  data    TEXT NOT NULL,                                -- 8 secretstream chunks, b64url
  PRIMARY KEY (file_id, part)
);
CREATE INDEX idx_files_item ON files(item_id);
