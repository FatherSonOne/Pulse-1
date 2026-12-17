// PR-022: "Go to source" must carry the record, and notes go to Archives.
import { describe, it, expect } from 'vitest';
import { searchSourceTarget } from '../searchSourceTarget';
import { AppView } from '../../types';

const at = new Date(2026, 11, 20, 15, 30);

describe('searchSourceTarget (PR-022)', () => {
  it('task opens the queue entry', () => {
    expect(searchSourceTarget({ id: 't1', type: 'task', timestamp: at }))
      .toEqual({ view: AppView.DECISIONS_TASKS, focus: { pulse_focus_task: 't1' }, urlParams: {} });
  });

  it('thread and contact carry their ids', () => {
    expect(searchSourceTarget({ id: 'th1', type: 'thread', timestamp: at })?.focus).toEqual({ pulse_focus_thread: 'th1' });
    expect(searchSourceTarget({ id: 'c1', type: 'contact', timestamp: at })?.focus).toEqual({ pulse_focus_contact: 'c1' });
  });

  it('event opens the calendar week of the event with the event selected', () => {
    expect(searchSourceTarget({ id: 'e1', type: 'event', timestamp: at })?.urlParams)
      .toEqual({ cal_event: 'e1', cal_view: 'week', cal_date: '2026-12-20' });
  });

  it('notes go to Archives, not the Dashboard', () => {
    expect(searchSourceTarget({ id: 'n1', type: 'note', timestamp: at })?.view).toBe(AppView.ARCHIVES);
  });
});
