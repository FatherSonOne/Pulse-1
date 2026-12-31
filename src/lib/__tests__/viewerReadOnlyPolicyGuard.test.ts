import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * PR-085 guard: viewers are read-only on shared workspace content.
 * The rule lives in the database; this pins the migration that sets it so a
 * later edit cannot quietly point write policies back at the read permission.
 */
const sql = readFileSync(
  resolve(__dirname, '../../../supabase/migrations/20261231041237_pr085_viewers_read_only.sql'),
  'utf8',
)
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');

describe('PR-085 viewers read-only migration', () => {
  it('defines the write test on the workspace.use permission', () => {
    expect(sql).toMatch(/FUNCTION public\.user_can_write_workspace\(ws_id uuid\)/);
    expect(sql).toMatch(/user_has_permission\(ws_id, 'workspace\.use'\)/);
  });

  it('moves only INSERT, UPDATE and DELETE policies', () => {
    expect(sql).toMatch(/cmd IN \('INSERT', 'UPDATE', 'DELETE'\)/);
    expect(sql).not.toMatch(/cmd IN \([^)]*'SELECT'/);
  });

  it('alters policies in place and never drops one', () => {
    expect(sql).toMatch(/ALTER POLICY %I ON %I\.%I/);
    expect(sql).not.toMatch(/DROP POLICY/i);
  });

  it('swaps the read test for the write test in both clauses', () => {
    const swaps = sql.match(/replace\(p\.(qual|with_check), 'user_has_workspace_access\(', 'user_can_write_workspace\('\)/g) ?? [];
    expect(swaps).toHaveLength(2);
  });
});
