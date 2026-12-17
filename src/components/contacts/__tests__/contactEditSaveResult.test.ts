import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// PR-100: a failed contact edit looked saved — updateContact resolves null on
// error and App wrote the edit into local state regardless.
const app = readFileSync(resolve(__dirname, '../../../App.tsx'), 'utf8');
const handler = app.slice(app.indexOf('const handleUpdateContact'), app.indexOf('const handleAddContact'));

describe('PR-100 contact edit checks the save result', () => {
  it('keeps the result of updateContact', () => {
    expect(handler).toMatch(/const saved = await dataService\.updateContact\(/);
  });

  it('toasts and returns before touching local state when the save failed', () => {
    const guard = handler.indexOf('if (!saved');
    const setState = handler.indexOf('setContacts(');
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(setState);
    expect(handler.slice(guard, setState)).toMatch(/toast\.error\([\s\S]*return;/);
  });
});
