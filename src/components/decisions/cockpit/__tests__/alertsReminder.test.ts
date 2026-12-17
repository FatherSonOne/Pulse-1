import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const rpc = vi.fn();
vi.mock('../../../../services/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { remindDecisionVoters } from '../decisionReminder';

// PR-081: the alerts panel's "Send reminder" toasted "Reminder queued" and sent nothing.
const hub = readFileSync(resolve(__dirname, '../CockpitHub.tsx'), 'utf8');
const sendCase = hub.slice(hub.indexOf("case 'send_reminder'"), hub.indexOf("case 'reassign'"));

describe('PR-081 alerts Send reminder', () => {
  beforeEach(() => rpc.mockReset());

  it('calls the real notify path instead of a fake toast', () => {
    expect(sendCase).not.toMatch(/Reminder queued/);
    expect(sendCase).toMatch(/remindDecisionVoters\(nudge\.relatedId\)/);
  });

  it('remindDecisionVoters uses notify_decision_voters and returns the count', async () => {
    rpc.mockResolvedValue({ data: 2, error: null });
    await expect(remindDecisionVoters('d1')).resolves.toBe(2);
    expect(rpc).toHaveBeenCalledWith('notify_decision_voters', { p_decision_id: 'd1' });
  });

  it('rejects on an RPC error', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('boom') });
    await expect(remindDecisionVoters('d1')).rejects.toThrow('boom');
  });
});
