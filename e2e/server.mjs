// Starts the built app on a Worker with an empty database, for the E2E tests.
import { spawn, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { localVars } from '../scripts/local-vars.mjs';

const { PORT, SETUP_TOKEN } = process.env;
const state = '.wrangler/e2e';
const wrangler = 'node_modules/wrangler/bin/wrangler.js';
const env = { ...process.env, CI: '1' }; // never ask questions

rmSync(state, { recursive: true, force: true });
const migrate = ['d1', 'migrations', 'apply', 'mcv-db', '--local', '--persist-to', state];
const migrated = spawnSync(process.execPath, [wrangler, ...migrate], { stdio: 'inherit', env });
if (migrated.status !== 0) process.exit(1);

const vars = { ...(await localVars(`http://localhost:${PORT}`)), SETUP_TOKEN };
const flags = Object.entries(vars).flatMap(([key, value]) => ['--var', `${key}:${value}`]);
const args = ['dev', '--port', PORT, '--persist-to', state, ...flags];
const worker = spawn(process.execPath, [wrangler, ...args], { env });
for (const stream of ['stdout', 'stderr']) {
  worker[stream].on('data', (data) => {
    process[stream].write(data);
    // Workers allow less during start-up than tests do, so only this run can tell.
    if (String(data).includes('Warm-up failed')) {
      worker.kill();
      process.exit(1);
    }
  });
}
worker.on('exit', (code) => process.exit(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => worker.kill(signal));
