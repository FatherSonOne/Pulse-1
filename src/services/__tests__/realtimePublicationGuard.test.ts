// PR-115 (platform review): a postgres_changes subscription on a table that is
// not in the supabase_realtime publication connects and never delivers.
// This guard fails when src/ subscribes to a table that no migration adds to
// the publication.

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..', '..');
const SRC = join(ROOT, 'src');
const MIGRATIONS = join(ROOT, 'supabase', 'migrations');

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : walk(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [full] : [];
  });

const subscribedTables = (): Set<string> => {
  const tables = new Set<string>();
  for (const file of walk(SRC)) {
    const text = readFileSync(file, 'utf8');
    if (!text.includes('postgres_changes')) continue;
    for (const m of text.matchAll(/table:\s*['"`]([a-z_]+)['"`]/g)) tables.add(m[1]);
  }
  return tables;
};

const publishedInMigrations = (): string => readdirSync(MIGRATIONS)
  .filter((name) => name.endsWith('.sql'))
  .map((name) => readFileSync(join(MIGRATIONS, name), 'utf8'))
  .filter((sql) => /supabase_realtime/i.test(sql))
  .join('\n');

describe('realtime publication covers every subscribed table (PR-115)', () => {
  it('finds the subscriptions it is guarding', () => {
    expect(subscribedTables().size).toBeGreaterThan(30);
  });

  it('every table the client subscribes to is added to supabase_realtime by a migration', () => {
    const sql = publishedInMigrations();
    const missing = [...subscribedTables()]
      .filter((table) => !new RegExp(`(ADD TABLE\\s+(public\\.)?${table}\\b|'${table}')`, 'i').test(sql))
      .sort();
    expect(missing).toEqual([]);
  });
});
