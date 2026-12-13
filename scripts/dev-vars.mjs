// Creates .dev.vars (gitignored) if it is missing, then prints the local setup link.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { localVars } from './local-vars.mjs';

const origin = 'http://localhost:8787';
const file = new URL('../.dev.vars', import.meta.url);
if (!existsSync(file)) {
  const lines = Object.entries(await localVars(origin)).map(
    ([key, value]) => `${key}="${value}"\n`,
  );
  writeFileSync(file, lines.join(''));
}

const token = /^SETUP_TOKEN="(.+)"$/m.exec(readFileSync(file, 'utf8'))?.[1];
console.log(`\nLocal setup link: ${origin}/setup#token=${token}\n`);
