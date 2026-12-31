/**
 * How a decision closes by vote (PR-154, decided 2026-12-30).
 *
 *   consensus / unanimous  every voting member approves
 *   majority               more than half of voting members approve
 *   authority              never closes by vote; the owner decides
 *
 * Voting members are the workspace's members whose role is not `viewer`.
 * The database rule is `check_decision_threshold()` (migration
 * 20261231015011_pr154_decision_voting_method.sql); `votePasses` mirrors it so
 * screens can explain a result. The trigger stays the source of truth.
 *
 * `decisions.voting_method` holds this value. `decisions.decision_type` is the
 * category (general / technical / product / process) and is a different thing.
 */
export const VOTING_METHODS = ['consensus', 'majority', 'unanimous', 'authority'] as const;
export type VotingMethod = (typeof VOTING_METHODS)[number];

/** Used when a decision was created without a method. Matches the column default. */
export const DEFAULT_VOTING_METHOD: VotingMethod = 'majority';

const ALIASES: Record<string, VotingMethod> = {
  majority_vote: 'majority',
  unanimity: 'unanimous',
};

/** Reads a stored or template value. Returns undefined for anything that is not a voting method. */
export function parseVotingMethod(raw: unknown): VotingMethod | undefined {
  if (typeof raw !== 'string') return undefined;
  const key = raw.trim().toLowerCase();
  if ((VOTING_METHODS as readonly string[]).includes(key)) return key as VotingMethod;
  return ALIASES[key];
}

export function votingMethodLabel(method: VotingMethod): string {
  switch (method) {
    case 'consensus':
      return 'Consensus: everyone approves';
    case 'unanimous':
      return 'Unanimous: everyone approves';
    case 'majority':
      return 'Majority: more than half approve';
    case 'authority':
      return 'Authority: the owner decides';
  }
}

/** Whether `approvals` out of `voters` closes a decision under `method`. */
export function votePasses(method: VotingMethod, approvals: number, voters: number): boolean {
  if (method === 'authority' || voters <= 0) return false;
  if (method === 'majority') return approvals * 2 > voters;
  return approvals >= voters;
}
