// PR-046: a Briefing signal's person must open that contact.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveSignalContactId } from '../resolveSignalContact';

const contacts = [
  { id: 'c1', name: 'Ada Lovelace', email: 'ada@example.com', phone: '+1 (555) 010-2000' },
  { id: 'c2', name: 'Alan Turing', email: 'alan@example.com', phone: '' },
  { id: 'c3', name: 'Alan Turing', email: 'alan2@example.com', phone: '' },
];

describe('resolveSignalContactId (PR-046)', () => {
  it('matches id, email (any case) and phone digits', () => {
    expect(resolveSignalContactId(contacts, 'c1')).toBe('c1');
    expect(resolveSignalContactId(contacts, 'ADA@example.com')).toBe('c1');
    expect(resolveSignalContactId(contacts, '555-010-2000')).toBe('c1');
  });
  it('matches a unique name only', () => {
    expect(resolveSignalContactId(contacts, 'ada lovelace')).toBe('c1');
    expect(resolveSignalContactId(contacts, 'Alan Turing')).toBeNull();
  });
  it('returns null for nothing', () => {
    expect(resolveSignalContactId(contacts, undefined)).toBeNull();
    expect(resolveSignalContactId(contacts, 'nobody')).toBeNull();
  });
  it('App passes the subject through for both analytics views', () => {
    const app = readFileSync(join(__dirname, '..', '..', '..', 'App.tsx'), 'utf8');
    expect(app).not.toMatch(/onOpenContact=\{\(\) => setView\(AppView\.CONTACTS\)\}/);
    expect(app.match(/onOpenContact=\{handleOpenSignalContact\}/g)?.length).toBe(2);
  });
});
