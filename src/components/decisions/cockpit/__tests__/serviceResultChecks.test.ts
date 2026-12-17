import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// PR-079: taskService / decisionService resolve false or null on error, but
// the cockpit awaited them as if they threw, so failures toasted success.
const hub = readFileSync(resolve(__dirname, '../CockpitHub.tsx'), 'utf8');
const detail = readFileSync(resolve(__dirname, '../focal/DecisionDetail.tsx'), 'utf8');

/** Lines that call the service and drop the result on the floor. */
function uncheckedCalls(src: string, call: RegExp): string[] {
  return src
    .split('\n')
    .filter((l) => call.test(l))
    .filter((l) => /^\s*await\s/.test(l));
}

describe('PR-079 cockpit checks service results', () => {
  it('no bare await of a task write in CockpitHub', () => {
    expect(uncheckedCalls(hub, /taskService\.(updateTaskStatus|updateTask|deleteTask)\(/)).toEqual([]);
  });

  it('no bare await of castVote', () => {
    expect(uncheckedCalls(hub, /decisionService\.castVote\(/)).toEqual([]);
    expect(uncheckedCalls(detail, /decisionService\.castVote\(/)).toEqual([]);
  });

  it('bulk complete reports false results', () => {
    const bulk = hub.slice(hub.indexOf('const handleBulkComplete'), hub.indexOf('const handleBulkDelete'));
    expect(bulk).toMatch(/failedIds\(taskIds, results\)/);
  });
});
