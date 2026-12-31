import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * PR-039 guard: the workspace audit log is written by database triggers.
 * The app cannot write it (the insert policy is false for clients), so if
 * these triggers go, the log in Settings silently goes empty again.
 */
const dir = join(__dirname, '..', '..', '..', 'supabase', 'migrations');
const file = readdirSync(dir).find((f) => f.endsWith('_pr039_workspace_audit_triggers.sql'));
const sql = (file ? readFileSync(join(dir, file), 'utf8') : '')
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');

describe('PR-039 workspace audit triggers', () => {
  it('has the migration', () => {
    expect(file).toBeDefined();
  });

  it('covers members, invites, the workspace and its settings', () => {
    for (const table of ['workspace_members', 'workspace_invites', 'workspaces', 'workspace_settings']) {
      expect(sql).toMatch(new RegExp(`ON public\\.${table}\\s+FOR EACH ROW EXECUTE FUNCTION public\\.audit_workspace_change\\(\\)`));
    }
  });

  it('records every action the card listed', () => {
    for (const action of [
      'member.added', 'member.role_changed', 'member.removed',
      'invite.created', 'invite.accepted', 'invite.cancelled',
      'workspace.renamed', 'workspace.ownership_transferred', 'workspace.settings_changed',
    ]) {
      expect(sql).toContain(`'${action}'`);
    }
  });

  it('logs setting names only, never their values', () => {
    expect(sql).toMatch(/jsonb_build_object\('fields', to_jsonb\(v_fields\)\)/);
    expect(sql).not.toMatch(/to_jsonb\(NEW\)\s*\)\s*;/);
  });

  it('can never block the change it describes', () => {
    expect(sql).toMatch(/EXCEPTION WHEN others THEN\s+RAISE WARNING 'audit_workspace_change skipped/);
    expect(sql).toMatch(/AFTER INSERT OR UPDATE OF role OR DELETE ON public\.workspace_members/);
  });

  it('marks changes with no signed-in person as system', () => {
    expect(sql).toMatch(/jsonb_build_object\('actor', 'system'\)/);
  });

  it('keeps the writer away from clients and changes nothing that exists', () => {
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.audit_workspace_write\([^)]*\) FROM PUBLIC, anon, authenticated/);
    expect(sql).not.toMatch(/\bDROP\b|ALTER POLICY|ALTER TABLE/);
  });
});
