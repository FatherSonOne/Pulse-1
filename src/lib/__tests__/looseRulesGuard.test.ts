import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * PR-111 / PR-106 / PR-150 guard. Three rules were tightened in one migration;
 * a later migration must not quietly reopen them.
 */
const dir = join(__dirname, '..', '..', '..', 'supabase', 'migrations');
const files = readdirSync(dir).filter((f) => /^\d{14}_.*\.sql$/.test(f)).sort();
const strip = (s: string) => s.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
const fix = files.find((f) => f.endsWith('_pr111_pr106_pr150_tighten_rules.sql'));
const sql = fix ? strip(readFileSync(join(dir, fix), 'utf8')) : '';
const later = files
  .filter((f) => fix !== undefined && f > fix)
  .map((f) => strip(readFileSync(join(dir, f), 'utf8')))
  .join('\n');

describe('loose database rules stay tightened', () => {
  it('has the migration', () => {
    expect(fix).toBeDefined();
  });

  it('PR-111: only the sender can update a message', () => {
    expect(sql).toMatch(/ALTER POLICY "Users can update their sent messages" ON public\.pulse_messages\s+USING \(sender_id = auth\.uid\(\)\)\s+WITH CHECK \(sender_id = auth\.uid\(\)\)/);
    expect(later).not.toMatch(/"Users can update their sent messages"[\s\S]{0,200}recipient_id/);
  });

  it('PR-106: nobody inserts booking requests directly', () => {
    expect(sql).toMatch(/DROP POLICY IF EXISTS booking_requests_public_insert ON public\.booking_requests/);
    expect(later).not.toMatch(/CREATE POLICY\s+"?booking_requests_public_insert/);
  });

  it('PR-150: CRM credentials are owner-only and inserts still work', () => {
    expect(sql).toMatch(/DROP POLICY IF EXISTS crm_integrations_workspace_all ON public\.crm_integrations/);
    expect(sql).toMatch(/ALTER TABLE public\.crm_integrations ALTER COLUMN user_id SET DEFAULT auth\.uid\(\)/);
    expect(sql.indexOf('SET DEFAULT auth.uid()')).toBeLessThan(sql.indexOf('DROP POLICY IF EXISTS crm_integrations_workspace_all'));
    expect(later).not.toMatch(/CREATE POLICY\s+"?crm_integrations_workspace_all/);
  });
});
