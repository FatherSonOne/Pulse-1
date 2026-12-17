import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { restoreInOrder, failedIds, BULK_DELETE_UNDO_MS } from '../deferredBulkDelete';

// PR-049: decisions-cockpit bulk delete had no confirmation and no undo.
const hub = readFileSync(resolve(__dirname, '../CockpitHub.tsx'), 'utf8');
const handler = hub.slice(hub.indexOf('const handleBulkDelete'), hub.indexOf('const taskActions'));

describe('PR-049 bulk delete undo', () => {
  it('shows an Undo toast and defers the delete behind a timer', () => {
    expect(handler).toMatch(/pulseToast\(/);
    expect(handler).toMatch(/undo:\s*\{/);
    expect(handler).toMatch(/window\.setTimeout\([\s\S]*BULK_DELETE_UNDO_MS\)/);
    // The delete call lives only inside the deferred commit.
    const beforeCommit = handler.slice(0, handler.indexOf('const commit'));
    expect(beforeCommit).not.toMatch(/taskService\.deleteTask/);
  });

  it('commits a pending delete when the cockpit unmounts', () => {
    expect(hub).toMatch(/useEffect\(\(\) => \(\) => flushPendingBulkDelete\(\)/);
  });

  it('gives a 6 second window', () => {
    expect(BULK_DELETE_UNDO_MS).toBe(6000);
  });

  it('restores removed tasks in their original positions', () => {
    const a = { id: 'a' }, b = { id: 'b' }, c = { id: 'c' }, d = { id: 'd' };
    expect(restoreInOrder([a, c], [b, d], ['a', 'b', 'c', 'd'])).toEqual([a, b, c, d]);
    expect(restoreInOrder([a, b], [b], ['a', 'b'])).toEqual([a, b]);
  });

  it('reports deletes that resolved false as failures', () => {
    expect(failedIds(['x', 'y', 'z'], [true, false, true])).toEqual(['y']);
  });
});
