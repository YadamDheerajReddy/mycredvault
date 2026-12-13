import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { expect, it } from 'vitest';
import * as schema from '../src/db/schema.ts';
import { rows } from './helpers.ts';

const tables = Object.values(schema)
  .map((table) => getTableConfig(table))
  .map(({ name, columns }) => [name, columns] as const);

it.each(tables)('the typed schema matches the migration: %s', async (name, columns) => {
  const typed = columns.map((column) => `${column.name} ${column.getSQLType().toUpperCase()}`);
  const actual = await rows<{ name: string; type: string }>(`PRAGMA table_info(${name})`);
  expect(typed.sort()).toEqual(actual.map((column) => `${column.name} ${column.type}`).sort());
});
