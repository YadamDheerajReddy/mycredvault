// Prints a Markdown table with the SHA-256 of every built file (TRD §6.5).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const dist = join(import.meta.dirname, '../apps/web/dist');

console.log('SHA-256 of the deployed files:\n\n| File | SHA-256 |\n| --- | --- |');
for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  const hash = createHash('sha256').update(readFileSync(path)).digest('hex');
  console.log(`| \`${relative(dist, path).replaceAll('\\', '/')}\` | \`${hash}\` |`);
}
