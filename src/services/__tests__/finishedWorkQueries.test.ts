// PR-078 (platform review): finished work had no screen. The Archive tab read
// only rows with archived_at set, and nothing in the app ever sets it, so done
// tasks and decided decisions were invisible everywhere. These tests pin the
// read path the Archive tab now uses: archived OR finished-by-status.
// Mocks supabaseClient — no network.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { supabase } from '../supabaseClient';
import { createMockQueryBuilder } from './helpers/supabaseMock';
import { taskService } from '../taskService';
import { decisionService } from '../decisionService';

vi.mock('../supabaseClient', () => ({ supabase: { from: vi.fn() } }));
vi.mock('../ecosystemNotifyService', () => ({
  ecosystemNotifyService: { notifyTaskCreated: vi.fn(), notifyDecisionCreated: vi.fn() },
}));
vi.mock('../ai/aiService', () => ({ invokeAIJson: vi.fn() }));

const fromMock = vi.mocked(supabase.from);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('taskService.getFinishedTasks', () => {
  it('includes done and cancelled tasks that were never archived', async () => {
    const builder = createMockQueryBuilder({
      data: [{ id: 't1', title: 'Send the deck', status: 'done', archived_at: null }],
      error: null,
    });
    fromMock.mockReturnValue(builder as any);

    const result = await taskService.getFinishedTasks('ws-1');

    expect(fromMock).toHaveBeenCalledWith('extracted_tasks');
    expect(builder.eq).toHaveBeenCalledWith('workspace_id', 'ws-1');
    // The discriminating filter: the old archive read used
    // .not('archived_at', 'is', null) alone, which excludes this row.
    expect(builder.or).toHaveBeenCalledWith('archived_at.not.is.null,status.in.(done,cancelled)');
    expect(builder.not).not.toHaveBeenCalled();
    expect(result.map((t) => t.id)).toEqual(['t1']);
  });

  it('returns [] on a query error', async () => {
    fromMock.mockReturnValue(createMockQueryBuilder({ data: null, error: { message: 'boom' } }) as any);
    expect(await taskService.getFinishedTasks('ws-1')).toEqual([]);
  });
});

describe('decisionService.getFinishedDecisions', () => {
  it('includes decided and cancelled decisions and aliases proposal_text to title', async () => {
    const builder = createMockQueryBuilder({
      data: [
        { id: 'd1', proposal_text: 'Ship Friday', created_by: 'u1', status: 'decided', archived_at: null, votes: [] },
      ],
      error: null,
    });
    fromMock.mockReturnValue(builder as any);

    const result = await decisionService.getFinishedDecisions('ws-1');

    expect(fromMock).toHaveBeenCalledWith('decisions');
    expect(builder.eq).toHaveBeenCalledWith('workspace_id', 'ws-1');
    expect(builder.or).toHaveBeenCalledWith('archived_at.not.is.null,status.in.(decided,cancelled)');
    expect(builder.not).not.toHaveBeenCalled();
    // decisions has no title column; without the alias the Archive row is
    // blank and the Archive search throws on title.toLowerCase().
    expect(result[0].title).toBe('Ship Friday');
    expect(result[0].proposed_by).toBe('u1');
    expect(result[0].vote_counts).toBeDefined();
  });

  it('returns [] on a query error', async () => {
    fromMock.mockReturnValue(createMockQueryBuilder({ data: null, error: { message: 'boom' } }) as any);
    expect(await decisionService.getFinishedDecisions('ws-1')).toEqual([]);
  });
});
