// PR-009 Phase 4 (platform review): `extracted_tasks` is the one task store.
// The legacy `tasks` table is frozen: no code in src/ may read it, write it
// or subscribe to it. This guard fails if a new path slips back in.
//
// Allowed on purpose:
// - logosVisionService.ts: its `tasks` is the Logos Vision database, reached
//   through its own createClient, not Pulse's table.
// - test files, which may name the table in fixtures and assertions.

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SRC = join(__dirname, '..', '..');
const ALLOWED = new Set(['services/logosVisionService.ts']);
const PATTERNS = [
  /\.from\(\s*['"`]tasks['"`]\s*\)/, // supabase.from('tasks')
  /table:\s*['"`]tasks['"`]/, // realtime postgres_changes on public.tasks
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      return name === '__tests__' || name === 'node_modules' ? [] : sourceFiles(full);
    }
    return /\.(ts|tsx)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) ? [full] : [];
  });
}

describe('legacy tasks table is frozen (PR-009 Phase 4)', () => {
  it('no src/ code reads, writes or subscribes to public.tasks', () => {
    const hits: string[] = [];
    for (const file of sourceFiles(SRC)) {
      const rel = relative(SRC, file).split(sep).join('/');
      if (ALLOWED.has(rel)) continue;
      readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .forEach((line, i) => {
          if (PATTERNS.some((p) => p.test(line))) hits.push(`${rel}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(hits).toEqual([]);
  });
});
