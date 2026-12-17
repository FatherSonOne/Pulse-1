// PR-020: Dashboard rows write pulse_focus_decision / pulse_focus_task /
// pulse_focus_thread; these tests pin that something reads each of them.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { takeCockpitFocus } from '../triage/cockpitFocus';
import { takeFocusThread } from '../../../Messages/focusThread';

const memoryStorage = (init: Record<string, string>) => {
  const data = new Map(Object.entries(init));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    removeItem: (k: string) => { data.delete(k); },
    data,
  };
};

describe('cockpit focus sentinels (PR-020)', () => {
  it('maps a focused decision to its queue id and drains both keys', () => {
    const s = memoryStorage({ pulse_focus_decision: 'd1', pulse_focus_task: 't1' });
    expect(takeCockpitFocus(s)).toBe('dec-d1');
    expect(s.data.size).toBe(0);
  });

  it('maps a focused task to its queue id', () => {
    expect(takeCockpitFocus(memoryStorage({ pulse_focus_task: 't9' }))).toBe('task-t9');
  });

  it('returns null with no sentinel', () => {
    expect(takeCockpitFocus(memoryStorage({}))).toBeNull();
  });

  it('TriageView selects the drained focus entry', () => {
    const src = readFileSync(join(__dirname, '..', 'triage', 'TriageView.tsx'), 'utf8');
    expect(src).toMatch(/takeCockpitFocus\(/);
  });
});

describe('thread focus sentinel (PR-020)', () => {
  it('waits while threads load', () => {
    const s = memoryStorage({ pulse_focus_thread: 'th1' });
    expect(takeFocusThread(s, [], true)).toBeNull();
    expect(s.data.get('pulse_focus_thread')).toBe('th1');
  });

  it('returns the thread once loaded and drains the key', () => {
    const s = memoryStorage({ pulse_focus_thread: 'th1' });
    expect(takeFocusThread(s, [{ id: 'th0' }, { id: 'th1' }], false)).toBe('th1');
    expect(s.data.size).toBe(0);
  });

  it('drains but returns null for an unknown thread', () => {
    const s = memoryStorage({ pulse_focus_thread: 'gone' });
    expect(takeFocusThread(s, [{ id: 'th0' }], false)).toBeNull();
    expect(s.data.size).toBe(0);
  });

  it('Messages opens the drained thread', () => {
    const src = readFileSync(join(__dirname, '..', '..', '..', 'Messages.tsx'), 'utf8');
    expect(src).toMatch(/takeFocusThread\(/);
  });
});
