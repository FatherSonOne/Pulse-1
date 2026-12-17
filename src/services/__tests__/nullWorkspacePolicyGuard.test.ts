// PR-144 (platform review): "workspace_id IS NULL OR user_has_workspace_access(...)"
// lets anyone, signed in or not, read and change a row that has no workspace.
// For each policy on the guarded tables, the LAST migration that creates it
// (by file order) must not carry an IS NULL branch, and the always-true
// "Allow inserting dependencies" policy must end up dropped.

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS = join(__dirname, '..', '..', '..', 'supabase', 'migrations');
const files = readdirSync(MIGRATIONS).filter((f) => /^\d{14}_.*\.sql$/.test(f)).sort();

const GUARDED = [
  'extracted_tasks_workspace_select', 'extracted_tasks_workspace_insert',
  'extracted_tasks_workspace_update', 'extracted_tasks_workspace_delete',
  'outcome_blockers_workspace_select', 'outcome_blockers_workspace_insert',
  'outcome_blockers_workspace_update', 'outcome_blockers_workspace_delete',
  'workspace_outcomes_workspace_select', 'workspace_outcomes_workspace_insert',
  'workspace_outcomes_workspace_update', 'workspace_outcomes_workspace_delete',
  'crm_integrations_workspace_all',
  'task_dependencies_workspace_select', 'task_dependencies_workspace_insert',
  'task_dependencies_workspace_delete',
  'decision_tasks_select', 'decision_tasks_insert', 'decision_votes_workspace_select',
];

const lastCreate = (policy: string): string | null => {
  let found: string | null = null;
  const re = new RegExp(`CREATE POLICY\\s+"?${policy}"?\\s+ON[\\s\\S]*?;`, 'gi');
  for (const f of files) {
    for (const m of readFileSync(join(MIGRATIONS, f), 'utf8').matchAll(re)) found = m[0];
  }
  return found;
};

describe('no policy on workspace tables passes rows with a NULL workspace (PR-144)', () => {
  it.each(GUARDED)('%s has no IS NULL branch in its latest definition', (policy) => {
    const sql = lastCreate(policy);
    expect(sql, `${policy} should be defined in a migration`).not.toBeNull();
    expect(sql!).not.toMatch(/workspace_id\s+IS\s+NULL/i);
  });

  it('the always-true task_dependencies insert policy is dropped after it was created', () => {
    const name = 'Allow inserting dependencies';
    let createdAt = -1;
    let droppedAt = -1;
    files.forEach((f, i) => {
      const sql = readFileSync(join(MIGRATIONS, f), 'utf8');
      if (sql.includes(`CREATE POLICY "${name}"`)) createdAt = i;
      if (sql.includes(`DROP POLICY IF EXISTS "${name}"`)) droppedAt = i;
    });
    expect(droppedAt).toBeGreaterThan(createdAt);
  });
});
