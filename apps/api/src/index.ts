import { env } from 'cloudflare:workers';
import { createApp } from './app.ts';
import type { Bindings } from './env.ts';
import { warmUp } from './warm-up.ts';

// Only makes the first request faster, so a failure must not stop the Worker.
await warmUp((env as unknown as Bindings).OPAQUE_SERVER_SETUP).catch(() => {
  console.warn('Warm-up failed');
});

export default createApp();
