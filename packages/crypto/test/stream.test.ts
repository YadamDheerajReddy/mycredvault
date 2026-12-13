import { randomBytes } from 'node:crypto';
import { beforeAll, expect, test } from 'vitest';
import {
  CHUNK_BYTES,
  CHUNK_OVERHEAD,
  chunkCount,
  decryptFile,
  encryptFile,
  FileDecryptor,
  FileEncryptor,
  ready,
} from '../src/index.ts';
import { flip, testKey, withCode } from './helpers.ts';

beforeAll(ready);

const key = testKey(6);

async function encrypt(data: Uint8Array) {
  const { header, chunks } = encryptFile(key, new Blob([new Uint8Array(data)]));
  const list: Uint8Array[] = [];
  for await (const chunk of chunks) list.push(chunk);
  return { header, chunks: list };
}

test.each([0, 1, CHUNK_BYTES - 1, CHUNK_BYTES, CHUNK_BYTES + 1, 3 * CHUNK_BYTES])(
  'a %i byte file round-trips',
  async (size) => {
    const data = randomBytes(size);
    const { header, chunks } = await encrypt(data);
    expect(chunks).toHaveLength(chunkCount(size));
    expect(Math.max(...chunks.map((c) => c.length))).toBeLessThanOrEqual(CHUNK_BYTES + 17);
    expect(chunks.reduce((n, c) => n + c.length, 0)).toBe(size + chunks.length * CHUNK_OVERHEAD);
    const blob = await decryptFile(key, header, chunks);
    expect(Buffer.compare(await blob.bytes(), data)).toBe(0);
  },
);

test('detects cut, reordered, repeated, extra and changed chunks', async () => {
  const { header, chunks } = await encrypt(randomBytes(2 * CHUNK_BYTES + 100));
  const [a, b, c] = chunks as [Uint8Array, Uint8Array, Uint8Array];
  const other = await encrypt(randomBytes(100));
  const bad = [
    [],
    [a, b],
    [a, c],
    [b, a, c],
    [a, a, b, c],
    [a, b, c, c],
    [a, b, flip(c, 0)],
    [a, b, flip(c, c.length - 1)],
    [a, b, c.slice(0, -1)],
    [a, b, c.slice(0, 5)],
    [a, b, ...other.chunks],
  ];
  for (const list of bad) {
    await expect(decryptFile(key, header, list)).rejects.toThrow(withCode('DECRYPT_FAILED'));
  }
});

test('changing any byte of a small file, its header or key is detected', async () => {
  const { header, chunks } = await encrypt(randomBytes(20));
  const chunk = chunks[0] as Uint8Array;
  const fails = async (k: Uint8Array, h: Uint8Array, c: Uint8Array) => {
    await expect(decryptFile(k, h, [c])).rejects.toThrow(withCode('DECRYPT_FAILED'));
  };
  for (let i = 0; i < chunk.length; i++) await fails(key, header, flip(chunk, i));
  for (let i = 0; i < header.length; i++) await fails(key, flip(header, i), chunk);
  await fails(testKey(7), header, chunk);
  await expect(decryptFile(key, header.slice(1), [chunk])).rejects.toThrow(withCode('BAD_FORMAT'));
});

test('enforces chunk sizes and the end of the stream', () => {
  const encryptor = new FileEncryptor(key);
  expect(() => encryptor.push(randomBytes(10), false)).toThrow(withCode('BAD_FORMAT'));
  expect(() => encryptor.push(randomBytes(CHUNK_BYTES + 1), true)).toThrow(withCode('BAD_FORMAT'));
  const last = encryptor.push(randomBytes(10), true);
  expect(() => encryptor.push(randomBytes(10), true)).toThrow(withCode('BAD_FORMAT'));
  const decryptor = new FileDecryptor(key, encryptor.header);
  expect(() => {
    decryptor.finish();
  }).toThrow('incomplete');
  expect(decryptor.pull(last)).toHaveLength(10);
  decryptor.finish();
});
