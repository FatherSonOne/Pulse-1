/**
 * decisionLifecycle — which lifecycle actions the focal pane offers for a
 * decision status (PR-077, option A decided 2026-12-11).
 *
 *   proposed → Start vote (→ voting) or Decide (→ decided)
 *   voting   → Decide (→ decided)
 *   decided / approved / cancelled → none
 *
 * The decision_vote_trigger closes a vote that passes its voting method
 * straight to `decided` (PR-154). `approved` was the old name for that and is
 * the same state (PR-080, decided 2026-12-30).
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
