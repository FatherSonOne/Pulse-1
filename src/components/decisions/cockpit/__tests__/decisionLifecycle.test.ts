// PR-077 (platform review): a new decision is created as `proposed`, but the
// queue and the focal pane only handled `voting`, and nothing in the app moved
// a decision out of `proposed`. Decided 2026-12-11 (option A): list proposed
// decisions in the queue with Start vote and Decide actions.

import { describe, it, expect } from 'vitest';
import { buildQueue } from '../triage/queueModel';
import { decisionLifecycleActions } from '../focal/decisionLifecycle';
import type { DecisionWithVotes } from '../../../../services/decisionService';

const dec = (over: Partial<DecisionWithVotes>): DecisionWithVotes =>
  ({
    id: 'd1',
    workspace_id: 'ws-1',
    title: 'Pick a venue',
    status: 'proposed',
    proposed_by: 'me',
    votes: [],
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...over,
  }) as unknown as DecisionWithVotes;

const ids = (groups: ReturnType<typeof buildQueue>, key: string) =>
  groups.find((g) => g.key === key)!.items.map((i) => i.id);

describe('buildQueue with proposed decisions', () => {
  it("puts the current user's own proposed decision in Needs you", () => {
    const q = buildQueue([], [dec({ id: 'd1', proposed_by: 'me' })], 'me');
    expect(ids(q, 'needs-you')).toContain('dec-d1');
  });

  it("puts a teammate's proposed decision in Upcoming, not Needs you", () => {
    const q = buildQueue([], [dec({ id: 'd2', proposed_by: 'them' })], 'me');
    expect(ids(q, 'needs-you')).not.toContain('dec-d2');
    expect(ids(q, 'upcoming')).toContain('dec-d2');
  });

  it('still lists voting decisions you have not voted on, once', () => {
    const q = buildQueue([], [dec({ id: 'd3', status: 'voting', proposed_by: 'me' })], 'me');
    expect(ids(q, 'needs-you').filter((id) => id === 'dec-d3')).toHaveLength(1);
    expect(ids(q, 'upcoming')).not.toContain('dec-d3');
  });

  it('does not list decided or cancelled decisions', () => {
    const q = buildQueue([], [dec({ id: 'd4', status: 'decided' }), dec({ id: 'd5', status: 'cancelled' })], 'me');
    expect(q.flatMap((g) => g.items)).toHaveLength(0);
  });
});

describe('decisionLifecycleActions', () => {
  it('offers Start vote and Decide on a proposed decision', () => {
    expect(decisionLifecycleActions('proposed')).toEqual({ startVote: true, decide: true });
  });
  it('offers Decide but not Start vote while voting', () => {
    expect(decisionLifecycleActions('voting')).toEqual({ startVote: false, decide: true });
  });
  it('offers neither once decided, approved or cancelled', () => {
    for (const s of ['decided', 'approved', 'cancelled']) {
      expect(decisionLifecycleActions(s)).toEqual({ startVote: false, decide: false });
    }
  });
});
