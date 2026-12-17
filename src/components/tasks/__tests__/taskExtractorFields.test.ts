// PR-025: the AI task extractor must use taskService.createTask's field names
// and the real workspace id, or the link, due date and assignee are dropped
// (and a thread id used as workspace_id fails the workspace policy).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p: string) => readFileSync(join(__dirname, '..', '..', p), 'utf8');

describe('TaskExtractor → taskService.createTask (PR-025)', () => {
  const src = read('tasks/TaskExtractor.tsx');
  const call = src.slice(src.indexOf('taskService.createTask({'), src.indexOf('});', src.indexOf('taskService.createTask({')));

  it('sends origin_message_id, assignee_id and deadline', () => {
    expect(call).toMatch(/origin_message_id:/);
    expect(call).toMatch(/assignee_id:/);
    expect(call).toMatch(/deadline:/);
  });

  it('no longer sends the misspelled keys', () => {
    expect(call).not.toMatch(/\bmessage_id:/);
    expect(call).not.toMatch(/\bassigned_to:/);
    expect(call).not.toMatch(/\bdue_date:/);
  });

  it('is mounted with the active workspace, not a thread id', () => {
    const modals = read('Messages/MessagesEndModals.tsx');
    expect(modals).toMatch(/workspaceId=\{getCurrentWorkspaceId\(\) \|\| ''\}/);
    expect(modals).not.toMatch(/workspaceId=\{props\.activeThread\?\.id/);
  });
});
