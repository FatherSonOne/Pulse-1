import { supabase } from '../../../services/supabase';

/**
 * PR-081: remind a decision's outstanding voters through the same RPC the
 * decision pane uses (notify_decision_voters → Web Push). Resolves to the
 * number of teammates actually reminded; rejects on an RPC error.
 */
export async function remindDecisionVoters(decisionId: string): Promise<number> {
  const { data, error } = await supabase.rpc('notify_decision_voters', { p_decision_id: decisionId });
  if (error) throw error;
  return typeof data === 'number' ? data : 0;
}
