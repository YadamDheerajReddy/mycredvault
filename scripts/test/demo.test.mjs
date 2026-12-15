import { itemSchema } from '../../packages/shared/src/vault.ts';
import { expect, it } from 'vitest';
import { inspect } from '../../apps/web/src/features/transfer/import.ts';
import { demoVault } from '../demo-vault.mjs';

it('every item of the demo vault can be imported', () => {
  const vault = demoVault();
  for (const item of vault.items) itemSchema.parse(item);
  const file = inspect(JSON.stringify(vault));
  expect(file.kind).toBe('ready');
  expect(file.parsed.failed).toEqual([]);
  expect(file.parsed.entries).toHaveLength(vault.items.length);
});
