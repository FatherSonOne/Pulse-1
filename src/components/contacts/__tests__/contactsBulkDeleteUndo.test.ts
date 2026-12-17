import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// PR-050: bulk delete of contacts (a hard delete) ran with no undo and no
// success message.
const src = readFileSync(resolve(__dirname, '../hybrid/ContactsHybridPeople.tsx'), 'utf8');
const handler = src.slice(src.indexOf('const handleBulkDelete'), src.indexOf('const handleShareToWorkspace'));
const en = JSON.parse(readFileSync(resolve(__dirname, '../../../i18n/locales/en.json'), 'utf8'));

describe('PR-050 contacts bulk delete undo', () => {
  it('shows an Undo toast and defers the hard delete behind a timer', () => {
    expect(handler).toMatch(/pulseToast\(/);
    expect(handler).toMatch(/undo:\s*\{/);
    expect(handler).toMatch(/window\.setTimeout\([\s\S]*BULK_DELETE_UNDO_MS\)/);
    const beforeCommit = handler.slice(0, handler.indexOf('const commit'));
    expect(beforeCommit).not.toMatch(/bulkDeleteContacts/);
  });

  it('hides pending contacts from the list during the window', () => {
    expect(src).toMatch(/base\.filter\(\(c\) => !pendingDeleteIds\.has\(c\.id\)\)/);
  });

  it('commits a pending delete when Contacts unmounts', () => {
    expect(src).toMatch(/useEffect\(\(\) => \(\) => flushPendingBulkDelete\(\)/);
  });

  it('has a success message', () => {
    expect(en.contacts.bulkToolbar.success_deleted_one).toBe('Deleted 1 contact.');
    expect(en.contacts.bulkToolbar.success_deleted_other).toMatch(/\{\{count\}\}/);
  });
});
