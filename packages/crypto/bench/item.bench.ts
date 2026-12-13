import { expect, test } from 'vitest';
import { decryptItem, encryptItem, randomBytes, ready } from '../src/index.ts';

const USER = '01900000-0000-7000-8000-000000000001';
const ID = '01900000-0000-7000-8000-00000000000a';

// Doc 06 §3: encrypt + decrypt must take less than 1 ms per item.
test('item encrypt + decrypt', { timeout: 30_000 }, async ({ bench }) => {
  await ready();
  const vk = randomBytes(32);
  const payload = {
    v: 1,
    type: 'login',
    title: 'Example account',
    username: 'someone@example.com',
    password: 'x'.repeat(32),
    urls: ['https://example.com/login'],
    notes: 'y'.repeat(600),
  };
  const result = await bench('1.5 KB item', () => {
    decryptItem(vk, USER, encryptItem(vk, USER, { id: ID, revision: 1, payload }));
  }).run();
  console.log(`Average: ${result.latency.mean.toFixed(3)} ms per item (limit: 1 ms)`);
  expect(result.latency.mean).toBeLessThan(1);
});
