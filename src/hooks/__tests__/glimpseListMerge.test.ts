import { describe, it, expect } from 'vitest';
import { prependIfNew, appendIfNew } from '../glimpseListMerge';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('Glimpse realtime list merge (PR-115)', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };

  it('adds a new row at the right end', () => {
    expect(prependIfNew([a], b)).toEqual([b, a]);
    expect(appendIfNew([a], b)).toEqual([a, b]);
  });

  it('ignores a row whose id is already listed', () => {
    const list = [a, b];
    expect(prependIfNew(list, { id: 'b' })).toBe(list);
    expect(appendIfNew(list, { id: 'a' })).toBe(list);
  });

  it('useGlimpse uses the dedupe helpers for realtime inserts', () => {
    const hook = readFileSync(join(__dirname, '..', 'useGlimpse.ts'), 'utf8');
    expect(hook).toMatch(/setConversations\(prev => prependIfNew\(prev, conversation\)\)/);
    expect(hook).toMatch(/setMessages\(\(prev\) => appendIfNew\(prev, message\)\)/);
  });
});
