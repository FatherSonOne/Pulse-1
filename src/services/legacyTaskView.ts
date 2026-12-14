/**
 * legacyTaskView — adapts canonical `extracted_tasks` rows to the legacy UI
 * task shape (`Task` in src/types.ts: completed / dueDate / listId) and back.
 *
 * PR-009 (decided 2026-12-11): extracted_tasks is the one task store. The
 * Calendar task panel, the Dashboard task list and the daily briefing still
 * render the legacy shape, so dataService.getTasks / updateTask read and write
 * extracted_tasks through this adapter instead of the legacy `tasks` table.
 */
import type { Task as LegacyTask } from '../types';

export interface ExtractedTaskRow {
  id: string;
  title: string;
  status: string;
  priority?: string | null;
  deadline?: string | null;
  assignee_id?: string | null;
  origin_message_id?: string | null;
  metadata?: Record<string, unknown> | null;
}

const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
type Priority = (typeof PRIORITIES)[number];

export function extractedToLegacyTask(row: ExtractedTaskRow): LegacyTask {
  const listId = typeof row.metadata?.list_id === 'string' ? row.metadata.list_id : 'work';
  const priority = PRIORITIES.includes(row.priority as Priority) ? (row.priority as Priority) : undefined;
  return {
    id: row.id,
    title: row.title,
    completed: row.status === 'done',
    dueDate: row.deadline ? new Date(row.deadline) : undefined,
    listId,
    assigneeId: row.assignee_id ?? undefined,
    originMessageId: row.origin_message_id ?? undefined,
    priority,
  };
}

/** Legacy partial update → extracted_tasks column patch. Only given fields. */
export function legacyTaskPatch(updates: Partial<LegacyTask>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (updates.title !== undefined) patch.title = updates.title;
  if (updates.completed !== undefined) {
    patch.status = updates.completed ? 'done' : 'todo';
    patch.completed_at = updates.completed ? new Date().toISOString() : null;
  }
  if (updates.dueDate !== undefined) patch.deadline = updates.dueDate ? updates.dueDate.toISOString() : null;
  if (updates.priority !== undefined) patch.priority = updates.priority;
  if (updates.assigneeId !== undefined) patch.assignee_id = updates.assigneeId;
  return patch;
}
