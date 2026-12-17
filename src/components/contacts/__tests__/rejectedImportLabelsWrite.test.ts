// PR-148 (platform review): the TrimWizard records fully-skipped Google labels in
// public.rejected_import_labels. The table's migration
// (20260523000001_rejected_import_labels.sql) grants authenticated only
// SELECT, INSERT and DELETE and has no UPDATE policy, so a plain upsert
// (ON CONFLICT DO UPDATE) is refused by Postgres. The write must be
// ON CONFLICT DO NOTHING (ignoreDuplicates: true), which needs INSERT only.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..', '..', '..');
const wizard = readFileSync(join(ROOT, 'src/components/contacts/TrimWizard.tsx'), 'utf8');
const migration = readFileSync(
  join(ROOT, 'supabase/migrations/20260523000001_rejected_import_labels.sql'),
  'utf8',
);

describe('rejected_import_labels write path (PR-148)', () => {
  it('the migration grants no UPDATE (the premise of this guard)', () => {
    expect(migration).toMatch(/GRANT SELECT, INSERT, DELETE ON public\.rejected_import_labels TO authenticated/);
    expect(migration).not.toMatch(/FOR UPDATE/i);
  });

  it('TrimWizard upserts with ignoreDuplicates so it needs INSERT only', () => {
    const call = wizard.match(/\.from\('rejected_import_labels'\)\s*\.upsert\(([\s\S]*?)\);/);
    expect(call, 'TrimWizard should write rejected_import_labels').not.toBeNull();
    expect(call![1]).toMatch(/ignoreDuplicates:\s*true/);
    expect(call![1]).toMatch(/onConflict:\s*'user_id,workspace_id,source,label_id'/);
  });
});
