// Checks a running deployment. Usage: node scripts/smoke.mjs <origin>
import { SECURITY_HEADERS } from '../packages/shared/src/security-headers.ts';

const origin = process.argv[2]?.replace(/\/$/, '');
if (!origin) {
  console.error('Usage: pnpm smoke <origin>   e.g. pnpm smoke http://localhost:8787');
  process.exit(2);
}

let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !detail ? '' : `  (${detail})`}`);
}

async function get(path) {
  const res = await fetch(origin + path, { signal: AbortSignal.timeout(15_000) });
  const wrong = Object.entries(SECURITY_HEADERS)
    .filter(([name, value]) => res.headers.get(name) !== value)
    .map(([name]) => name);
  check(`${path} has all security headers`, wrong.length === 0, `wrong or missing: ${wrong}`);
  return { res, text: await res.text() };
}

const home = await get('/');
check('/ serves the app', home.res.status === 200 && home.text.includes('<div id="root">'));

const script = home.text.match(/\/assets\/[\w-]+\.js/)?.[0];
check('/ links a hashed script', Boolean(script));
if (script) {
  const js = await get(script);
  check('script is cached forever', /immutable/.test(js.res.headers.get('Cache-Control') ?? ''));
}

const deep = await get('/login');
check('/login falls back to the app', deep.text.includes('<div id="root">'));

for (const [path, type, text] of [
  ['/security', 'text/html', '<div id="root">'],
  ['/manifest.webmanifest', 'application/manifest+json', '"start_url"'],
  ['/.well-known/security.txt', 'text/plain', 'Contact:'],
]) {
  const file = await get(path);
  const given = file.res.headers.get('Content-Type') ?? '';
  check(`${path} is there`, given.startsWith(type) && file.text.includes(text), given);
}

const health = await get('/api/health');
check('/api/health is ok', health.res.status === 200 && JSON.parse(health.text).ok === true);
check('/api/health is not cached', health.res.headers.get('Cache-Control') === 'no-store');

const missing = await get('/api/does-not-exist');
check(
  'unknown API route returns JSON 404',
  missing.res.status === 404 && !JSON.parse(missing.text).ok,
);

console.log(failures ? `\n${failures} check(s) failed.` : '\nAll checks passed.');
process.exitCode = failures ? 1 : 0;
