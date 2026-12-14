// PR-009 Phase 4 (platform review): the deprecated dataService task writers
// and the Dashboard task subscription go to the canonical extracted_tasks
// store, never to the frozen legacy `tasks` table.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { supabase } from '../supabase';
import { createMockQueryBuilder } from './helpers/supabaseMock';
import { dataService } from '../dataService';

vi.mock('../supabase', () => ({
  supabase: {
    from: vi.fn(),
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: 'user-1' } } })),
      getSession: vi.fn(async () => ({ data: { session: { user: { id: 'user-1' } } } })),
    },
    channel: vi.fn(),
    removeChannel: vi.fn(),
  },
}));
vi.mock('../ai/getWorkspaceId', () => ({ getCurrentWorkspaceId: vi.fn(() => 'ws-1') }));
vi.mock('../ecosystemNotifyService', () => ({ ecosystemNotifyService: { notifyTaskCreated: vi.fn() } }));

const fromMock = vi.mocked(supabase.from);
const channelMock = vi.mocked(supabase.channel);
const row = { id: 't9', title: 'Call Sam', status: 'todo', priority: 'high', deadline: null, metadata: { list_id: 'personal' } };
let builder: ReturnType<typeof createMockQueryBuilder>;

beforeEach(() => {
  vi.clearAllMocks();
  dataService.setUserId('user-1');
  builder = createMockQueryBuilder({ data: row, error: null });
  fromMock.mockImplementation(() => builder as any);
});

const tables = () => fromMock.mock.calls.map((c) => c[0]);

describe('deprecated dataService task writers', () => {
  it('createTask inserts into extracted_tasks for the active workspace', async () => {
    const task = await dataService.createTask({ title: 'Call Sam', completed: false, listId: 'personal', priority: 'high' });
    expect(tables()).toEqual(['extracted_tasks']);
    expect(builder.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        workspace_id: 'ws-1',
        title: 'Call Sam',
        status: 'todo',
        priority: 'high',
        metadata: expect.objectContaining({ list_id: 'personal', created_by: 'user-1' }),
      }),
    );
    expect(task).toMatchObject({ id: 't9', title: 'Call Sam', completed: false, listId: 'personal' });
  });

  it('deleteTask deletes from extracted_tasks', async () => {
    builder = createMockQueryBuilder({ data: null, error: null });
    expect(await dataService.deleteTask('t9')).toBe(true);
    expect(tables()).toEqual(['extracted_tasks']);
    expect(builder.eq).toHaveBeenCalledWith('id', 't9');
  });
});

describe('Dashboard task subscription', () => {
  it('listens to extracted_tasks for the workspace and maps rows to the legacy shape', async () => {
    const handlers: Array<{ cfg: { table: string; filter?: string }; cb: (p: { new: unknown }) => void }> = [];
    const chan = {
      on: vi.fn((_e: string, cfg: { table: string; filter?: string }, cb: (p: { new: unknown }) => void) => {
        handlers.push({ cfg, cb });
        return chan;
      }),
      subscribe: vi.fn(() => chan),
    };
    channelMock.mockReturnValue(chan as any);
    const onTaskUpdate = vi.fn();

    await dataService.subscribeToDashboardUpdates('ws-1', { onTaskUpdate });

    const tasksHandler = handlers.find((h) => h.cfg.table === 'extracted_tasks');
    expect(handlers.map((h) => h.cfg.table)).not.toContain('tasks');
    expect(tasksHandler?.cfg.filter).toBe('workspace_id=eq.ws-1');
    tasksHandler!.cb({ new: row });
    expect(onTaskUpdate).toHaveBeenCalledWith(expect.objectContaining({ id: 't9', completed: false, listId: 'personal' }));
    tasksHandler!.cb({ new: {} }); // DELETE events carry an empty `new`
    expect(onTaskUpdate).toHaveBeenCalledTimes(1);
  });
});
