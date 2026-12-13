/**
 * decisionLifecycle — which lifecycle actions the focal pane offers for a
 * decision status (PR-077, option A decided 2026-12-11).
 *
 *   proposed → Start vote (→ voting) or Decide (→ decided)
 *   voting   → Decide (→ decided)
 *   decided / approved / cancelled → none
 *
 * `approved` is set by the decision_vote_trigger when approvals reach the
 * threshold; whether it is the same state as `decided` is PR-080.
 */
export interface DecisionLifecycleActions {
  startVote: boolean;
  decide: boolean;
}

export function decisionLifecycleActions(status: string): DecisionLifecycleActions {
  return {
    startVote: status === 'proposed',
    decide: status === 'proposed' || status === 'voting',
  };
}
