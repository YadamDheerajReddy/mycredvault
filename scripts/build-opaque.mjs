/**
 * Makes a Cloudflare Workers build of @serenity-kit/opaque.
 *
 * The package carries its WebAssembly as base64 and compiles it at run time,
 * which Workers do not allow. This writes the same bytes to a .wasm file that
 * Wrangler compiles at deploy time. Nothing else in the library changes.
 * Runs on every `pnpm install`, so the output always matches the lockfile.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const source = new URL(
  '../apps/api/node_modules/@serenity-kit/opaque/esm/index.js',
  import.meta.url,
);
const out = new URL('../apps/api/src/generated/', import.meta.url);
const LOADER =
  /function wasmData\(imports\)\{return _loadWasmModule\(0, null, '([A-Za-z0-9+/=]+)'\)\}/;

const code = readFileSync(source, 'utf8');
const match = LOADER.exec(code);
if (!match) {
  throw new Error(
    '@serenity-kit/opaque changed how it loads WASM. Update scripts/build-opaque.mjs.',
  );
}

mkdirSync(out, { recursive: true });
writeFileSync(new URL('opaque.wasm', out), Buffer.from(match[1], 'base64'));
writeFileSync(
  new URL('opaque.js', out),
  `import wasmModule from './opaque.wasm';\n${code.replace(match[0], () => 'function wasmData(){return wasmModule}')}`,
);
writeFileSync(new URL('opaque.d.ts', out), "export * from '@serenity-kit/opaque';\n");
