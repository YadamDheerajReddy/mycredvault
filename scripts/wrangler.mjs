import { spawnSync } from 'node:child_process';

export function stop(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

export function wrangler(args, input) {
  return spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], {
    input,
    encoding: 'utf8',
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
  });
}
