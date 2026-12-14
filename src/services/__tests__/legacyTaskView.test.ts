// PR-009 Phase 3 (platform review): the Calendar task panel, the Dashboard
// task list and the daily briefing read tasks through dataService.getTasks,
// which read the legacy `tasks` table. Live 2026-12-14 that table holds only
// seed rows of a placeholder user, so every real user saw an empty list.
// These tests pin the switch to extracted_tasks and the shape adapter that
// keeps the legacy UI type (completed / dueDate / listId) working.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { supabase } from '../supabase';
import { createMockQueryBuilder } from './helpers/supabaseMock';
import { dataService } from '../dataService';
import { extractedToLegacyTask, legacyTaskPatch } from '../legacyTaskView';

vi.mock('../supabase', () => ({
  supabase: {
    from: vi.fn(),
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'user-1' } } })) },
    channel: vi.fn(),
    removeChannel: vi.fn(),
  },
}));
vi.mock('../ai/getWorkspaceId', () => ({ getCurrentWorkspaceId: vi.fn(() => 'ws-1') }));

const fromMock = vi.mocked(supabase.from);

const row = {
  id: 't1',
  workspace_id: 'ws-1',
  title: 'Send the deck',
  status: 'in_progress',
  priority: 'high',
  deadline: '2026-12-20T17:00:00Z',
  assignee_id: 'user-1',
  origin_message_id: 'm1',
  metadata: { list_id: 'personal' },
};

beforeEach(() => vi.clearAllMocks());

describe('extractedToLegacyTask', () => {
  it('maps the canonical row onto the legacy UI shape', () => {
    expect(extractedToLegacyTask(row)).toEqual({
      id: 't1',
      title: 'Send the deck',
      completed: false,
      dueDate: new Date('2026-12-20T17:00:00Z'),
      listId: 'personal',
      assigneeId: 'user-1',
      originMessageId: 'm1',
      priority: 'high',
    });
  });

  it('treats done as completed and defaults the list to work', () => {
    const t = extractedToLegacyTask({ ...row, status: 'done', deadline: null, metadata: {} });
    expect(t.completed).toBe(true);
    expect(t.dueDate).toBeUndefined();
    expect(t.listId).toBe('work');
  });
});

describe('legacyTaskPatch', () => {
  it('turns completed into a status and completed_at', () => {
    expect(legacyTaskPatch({ completed: true })).toMatchObject({ status: 'done' });
    expect(legacyTaskPatch({ completed: true }).completed_at).toEqual(expect.any(String));
    expect(legacyTaskPatch({ completed: false })).toEqual({ status: 'todo', completed_at: null });
  });

  it('maps the other legacy fields and leaves out what was not given', () => {
    expect(legacyTaskPatch({ title: 'X', dueDate: new Date('2026-12-21T00:00:00Z'), priority: 'low' })).toEqual({
      title: 'X',
      deadline: '2026-12-21T00:00:00.000Z',
      priority: 'low',
    });
  });
});

describe('dataService.getTasks', () => {
  it('reads the active workspace from extracted_tasks, not the legacy table', async () => {
    const q = createMockQueryBuilder({ data: [row], error: null });
    fromMock.mockReturnValue(q as any);

    const tasks = await dataService.getTasks();

    expect(fromMock).toHaveBeenCalledWith('extracted_tasks');
    expect(fromMock).not.toHaveBeenCalledWith('tasks');
    expect(q.eq).toHaveBeenCalledWith('workspace_id', 'ws-1');
    expect(q.is).toHaveBeenCalledWith('archived_at', null);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].title).toBe('Send the deck');
  });
});

describe('dataService.updateTask', () => {
  it('ticks a task done in extracted_tasks', async () => {
    const q = createMockQueryBuilder({ data: { ...row, status: 'done' }, error: null });
    fromMock.mockReturnValue(q as any);

    const saved = await dataService.updateTask('t1', { completed: true });

    expect(fromMock).toHaveBeenCalledWith('extracted_tasks');
    expect(q.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'done' }));
    expect(q.eq).toHaveBeenCalledWith('id', 't1');
    expect(saved?.completed).toBe(true);
  });
});
