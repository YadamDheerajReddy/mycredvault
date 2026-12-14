import { expect, it, vi } from 'vitest';
import { ready, server } from '../src/generated/opaque.js';
import { warmUp } from '../src/warm-up.ts';
import { network, rows } from './helpers.ts';

it('warms up without random numbers, the network or the database', async () => {
  await ready;
  const setup = server.createSetup();
  // Workers refuse this during start-up, and index.ts would only log a warning.
  const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation(() => {
    throw new Error('not allowed during start-up');
  });
  await warmUp(setup);
  random.mockRestore();
  expect(network).not.toHaveBeenCalled();
  expect(await rows('SELECT * FROM rate_limits')).toEqual([]);
});
