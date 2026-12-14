// PR-009 Phase 3b (platform review): the Dashboard productivity charts, the
// Dashboard "today's priorities", PulseAssistant's metrics and task search
// read the legacy `tasks` table, which live holds only seed rows of a
// placeholder user (Phase 0, 2026-12-14). These tests pin the switch to the
// canonical `extracted_tasks` store for the active workspace.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { supabase } from '../supabase';
import { createMockQueryBuilder } from './helpers/supabaseMock';
import { dataService } from '../dataService';
import { unifiedSearchService, taskSearchOrFilter } from '../unifiedSearchService';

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
const builders: Record<string, ReturnType<typeof createMockQueryBuilder>> = {};

beforeEach(() => {
  vi.clearAllMocks();
  for (const k of Object.keys(builders)) delete builders[k];
  fromMock.mockImplementation((table: string) => {
    const data = table === 'extracted_tasks'
      ? [{ id: 't1', title: 'Ship it', description: 'deck', status: 'todo', priority: 'urgent', deadline: '2026-12-14T09:00:00Z', extracted_at: '2026-12-10T00:00:00Z', metadata: {} }]
      : [];
    builders[table] = builders[table] ?? createMockQueryBuilder({ data, error: null });
    return builders[table] as any;
  });
});

const tables = () => fromMock.mock.calls.map((c) => c[0]);

describe('dataService productivity loaders', () => {
  it('getWeeklyProductivityData counts tasks completed per day in extracted_tasks', async () => {
    await dataService.getWeeklyProductivityData();
    expect(tables()).not.toContain('tasks');
    const q = builders.extracted_tasks;
    expect(q.eq).toHaveBeenCalledWith('workspace_id', 'ws-1');
    expect(q.eq).toHaveBeenCalledWith('status', 'done');
    expect(q.gte).toHaveBeenCalledWith('completed_at', expect.any(String));
  });

  it('getProductivityMetrics reads completed and total from extracted_tasks', async () => {
    await dataService.getProductivityMetrics();
    expect(tables()).not.toContain('tasks');
    expect(tables()).toContain('extracted_tasks');
    expect(builders.extracted_tasks.eq).toHaveBeenCalledWith('workspace_id', 'ws-1');
  });

  it("getTodaysPriorities lists open urgent/high tasks due by tomorrow from extracted_tasks", async () => {
    const items = await dataService.getTodaysPriorities();
    expect(tables()).not.toContain('tasks');
    const q = builders.extracted_tasks;
    expect(q.in).toHaveBeenCalledWith('priority', ['urgent', 'high']);
    expect(q.lte).toHaveBeenCalledWith('deadline', expect.any(String));
    expect(items.find((i) => i.type === 'task')).toMatchObject({ id: 't1', title: 'Ship it', urgency: 'urgent' });
  });
});

describe('task search', () => {
  it('builds a safe title/description filter', () => {
    expect(taskSearchOrFilter('ship deck')).toBe('title.ilike.%ship deck%,description.ilike.%ship deck%');
    expect(taskSearchOrFilter('a,b(c)')).toBe('title.ilike.%a b c%,description.ilike.%a b c%');
    expect(taskSearchOrFilter(' ,() ')).toBeNull();
  });

  it('searchTasks queries extracted_tasks for the active workspace', async () => {
    const results = await (unifiedSearchService as unknown as {
      searchTasks: (q: string, u: string) => Promise<{ id: string; type: string }[]>;
    }).searchTasks('ship', 'user-1');
    expect(tables()).toEqual(['extracted_tasks']);
    expect(builders.extracted_tasks.eq).toHaveBeenCalledWith('workspace_id', 'ws-1');
    expect(builders.extracted_tasks.or).toHaveBeenCalledWith('title.ilike.%ship%,description.ilike.%ship%');
    expect(results[0]).toMatchObject({ id: 't1', type: 'task' });
  });
});
