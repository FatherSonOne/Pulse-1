// PR-020: Dashboard rows (Decisions open, Team decisions waiting, Tasks due,
// Pulse nudges) set sessionStorage.pulse_focus_decision / pulse_focus_task to
// the record id before switching to Decisions & Tasks. This drains those
// sentinels once and returns the queue entry id TriageView selects
// (queueModel wraps ids as `dec-<id>` and `task-<id>`).

type FocusStorage = Pick<Storage, 'getItem' | 'removeItem'>;

export const COCKPIT_FOCUS_KEYS = { decision: 'pulse_focus_decision', task: 'pulse_focus_task' } as const;

export function takeCockpitFocus(storage: FocusStorage): string | null {
  try {
    const decisionId = storage.getItem(COCKPIT_FOCUS_KEYS.decision);
    const taskId = storage.getItem(COCKPIT_FOCUS_KEYS.task);
    storage.removeItem(COCKPIT_FOCUS_KEYS.decision);
    storage.removeItem(COCKPIT_FOCUS_KEYS.task);
    if (decisionId) return `dec-${decisionId}`;
    if (taskId) return `task-${taskId}`;
  } catch {
    // sessionStorage can throw in private modes; focus is best-effort.
  }
  return null;
}
