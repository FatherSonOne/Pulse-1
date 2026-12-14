// PR-009 Phase 1 / PR-143 (platform review): new tasks must land in the
// canonical `extracted_tasks` store through taskService.createTask, not in the
// legacy `tasks` table. Live 2026-12-14: legacy `tasks` has no
// `source_archive_id` column, so the Archive insert always failed, and Glimpse
// tasks went to a table the cockpit never reads.
// Mocks supabase + taskService — no network.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { supabase } from '../supabase';
import { createMockQueryBuilder } from './helpers/supabaseMock';
import { taskService } from '../taskService';
import { archiveService } from '../archiveService';
import { glimpseService } from '../glimpse/glimpseService';
import type { GlimpseMessage } from '../glimpse/glimpseTypes';

vi.mock('../supabase', () => ({
  supabase: {
    from: vi.fn(),
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'user-1' } } })) },
  },
}));
vi.mock('../taskService', () => ({ taskService: { createTask: vi.fn() } }));
vi.mock('../ai/getWorkspaceId', () => ({ getCurrentWorkspaceId: vi.fn(() => 'ws-1') }));
vi.mock('../googleDriveService', () => ({ googleDriveService: {} }));

const fromMock = vi.mocked(supabase.from);
const createTask = vi.mocked(taskService.createTask);
const tablesQueried = () => fromMock.mock.calls.map((c) => c[0]);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('archiveService.createTaskFromArchive', () => {
  it('creates the task in the canonical store with the archive as provenance', async () => {
    fromMock.mockImplementation(() =>
      createMockQueryBuilder({ data: { id: 'a1', title: 'Q3 notes', content: 'Body text', view_count: 0 }, error: null }) as any,
    );
    createTask.mockResolvedValue({ id: 't1' } as any);

    const result = await archiveService.createTaskFromArchive('a1');

    expect(tablesQueried()).not.toContain('tasks');
    expect(createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        workspace_id: 'ws-1',
        title: 'Task from: Q3 notes',
        created_by: 'user-1',
        metadata: expect.objectContaining({ source: 'archive', archive_id: 'a1' }),
      }),
    );
    expect(result).toEqual({ success: true, taskId: 't1' });
  });

  it('reports failure (not success) when the task cannot be created', async () => {
    fromMock.mockImplementation(() =>
      createMockQueryBuilder({ data: { id: 'a1', title: 'Q3 notes', content: 'Body', view_count: 0 }, error: null }) as any,
    );
    createTask.mockResolvedValue(null);
    expect(await archiveService.createTaskFromArchive('a1')).toEqual({ success: false });
  });
});

describe('glimpseService.createTaskFromActionItem', () => {
  const message = {
    id: '11111111-1111-1111-1111-111111111111',
    conversationId: 'c1',
    senderId: 'u2',
    senderName: 'Dana',
    createdAt: new Date('2026-12-01T10:00:00Z'),
    videoUrl: 'https://example.test/v.mp4',
  } as unknown as GlimpseMessage;

  it('dedups against and creates in the canonical store', async () => {
    const dedup = createMockQueryBuilder({ data: null, error: null });
    fromMock.mockReturnValue(dedup as any);
    createTask.mockResolvedValue({ id: 't9' } as any);

    const result = await glimpseService.createTaskFromActionItem('  Send the deck  ', message);

    expect(tablesQueried()).toEqual(['extracted_tasks']);
    expect(dedup.eq).toHaveBeenCalledWith('workspace_id', 'ws-1');
    expect(dedup.eq).toHaveBeenCalledWith('origin_message_id', message.id);
    expect(dedup.eq).toHaveBeenCalledWith('title', 'Send the deck');
    expect(createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        workspace_id: 'ws-1',
        title: 'Send the deck',
        origin_message_id: message.id,
        status: 'todo',
        created_by: 'user-1',
        metadata: expect.objectContaining({ source: 'glimpse', glimpse_message_id: message.id }),
      }),
    );
    expect(result).toEqual({ status: 'created', taskId: 't9' });
  });

  it('returns already-exists without creating a duplicate', async () => {
    fromMock.mockReturnValue(createMockQueryBuilder({ data: { id: 'old' }, error: null }) as any);
    const result = await glimpseService.createTaskFromActionItem('Send the deck', message);
    expect(result).toEqual({ status: 'already-exists', taskId: 'old' });
    expect(createTask).not.toHaveBeenCalled();
  });

  it('reads converted action items from the canonical store', async () => {
    const q = createMockQueryBuilder({ data: [{ origin_message_id: message.id, title: 'Send the deck' }], error: null });
    fromMock.mockReturnValue(q as any);
    const map = await glimpseService.getConvertedActionItems([message.id]);
    expect(tablesQueried()).toEqual(['extracted_tasks']);
    expect(q.eq).toHaveBeenCalledWith('workspace_id', 'ws-1');
    expect(map.get(message.id)?.has('Send the deck')).toBe(true);
  });
});
