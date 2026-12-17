// PR-024: "New task" (palette / global create) and the Dashboard briefing's
// task actions must open Decisions & Tasks, whose create overlay can actually
// create a task, not Calendar's legacy task panel (lists only, no create).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');

const body = (src: string, start: string, endMarker: string) => {
  const i = src.indexOf(start);
  expect(i, `${start} should exist`).toBeGreaterThan(-1);
  return src.slice(i, src.indexOf(endMarker, i));
};

describe('New task entry points (PR-024)', () => {
  it('handleNewTask uses the decisions section-action bridge', () => {
    const fn = body(read('App.tsx'), 'const handleNewTask = useCallback', '}, []);');
    expect(fn).toMatch(/target: 'decisions', action: 'task'/);
    expect(fn).toMatch(/AppView\.DECISIONS_TASKS/);
    expect(fn).not.toMatch(/AppView\.CALENDAR/);
  });

  it('Dashboard briefing task actions go to Decisions & Tasks', () => {
    const fn = body(read('components/Dashboard.tsx'), 'const handleAIFeatureClick', "case 'workload_balance'");
    expect(fn).not.toMatch(/openTaskPanel/);
    expect(fn).toMatch(/openDecisionsSection\('task'\)/);
    expect(fn).toMatch(/openDecisionsSection\('prioritize'\)/);
  });

  it('CockpitHub still drains the create-task and prioritize actions', () => {
    const hub = read('components/decisions/cockpit/CockpitHub.tsx');
    expect(hub).toMatch(/action === 'task'\) setCreateMode\(\{ mode: 'task' \}\)/);
    expect(hub).toMatch(/action === 'prioritize'\) setShowPrioritizer\(true\)/);
  });
});
