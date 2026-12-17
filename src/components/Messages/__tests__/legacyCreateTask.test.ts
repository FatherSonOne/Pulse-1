// PR-026: the legacy thread hover "Create Task" must save a real task before
// it shows "Task Created".
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = readFileSync(join(__dirname, '..', '..', 'Messages.tsx'), 'utf8');
const start = src.indexOf('const handleExtractTask = async');
const fn = src.slice(start, src.indexOf('\n  };', start));

describe('legacy thread Create Task (PR-026)', () => {
  it('persists through taskService.createTask', () => {
    expect(start).toBeGreaterThan(-1);
    expect(fn).toMatch(/await taskService\.createTask\(/);
  });

  it('marks the message only after a successful create', () => {
    expect(fn.indexOf('if (!created)')).toBeGreaterThan(-1);
    expect(fn.indexOf('relatedTaskId: created.title')).toBeGreaterThan(fn.indexOf('if (!created)'));
  });

  it('no longer fabricates a local task id', () => {
    expect(fn).not.toMatch(/id: `task-\$\{Date\.now\(\)\}`/);
  });
});
