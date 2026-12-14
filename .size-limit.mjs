import { readFileSync } from 'node:fs';

// Everything the page loads before it starts: the entry and the chunks it needs.
const dist = 'apps/web/dist';
const html = readFileSync(`${dist}/index.html`, 'utf8');
const path = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map(
  ([, file]) => dist + file,
);

export default [{ name: 'Initial JS', path, gzip: true, limit: '250 KB' }];
