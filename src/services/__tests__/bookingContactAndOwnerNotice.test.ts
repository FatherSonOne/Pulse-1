/**
 * PR-031 guard: a public booking adds the visitor to the owner's contacts and
 * emails the owner. Both are best-effort and must never undo a saved booking.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..', '..', '..');
const dir = join(root, 'supabase', 'migrations');
const strip = (s: string) => s.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
const file = (suffix: string) => {
  const f = readdirSync(dir).find(n => n.endsWith(suffix));
  return f ? strip(readFileSync(join(dir, f), 'utf8')) : '';
};
const sql = file('_pr031_booking_creates_contact.sql');
const previous = file('_pr032_booking_slots_server.sql');
const fn = readFileSync(join(root, 'supabase', 'functions', 'book-slot', 'index.ts'), 'utf8');

describe('PR-031 migration', () => {
  it('exists and redefines confirm_booking', () => {
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.confirm_booking\(/);
  });

  it('keeps every rule from the PR-032 version', () => {
    const body = (s: string) => s.slice(s.indexOf('FUNCTION public.confirm_booking('));
    const kept = body(previous)
      .split('\n')
      .map(l => l.trim())
      .filter(l => l.length > 0);
    const now = body(sql);
    for (const line of kept) expect(now).toContain(line);
  });

  it('adds a contact only when the owner has none with that email', () => {
    expect(sql).toMatch(/IF NOT EXISTS \(\s+SELECT 1 FROM public\.contacts c\s+WHERE c\.user_id = v_page\.user_id\s+AND lower\(btrim\(c\.email\)\) = lower\(btrim\(p_email\)\)/);
    expect(sql).toMatch(/INSERT INTO public\.contacts \(user_id, name, email, source, platform, external_id, notes\)/);
    expect(sql).toMatch(/'local', 'booking'/);
    expect(sql).toMatch(/ON CONFLICT \(user_id, platform, external_id\) DO NOTHING/);
    expect(sql).not.toMatch(/UPDATE public\.contacts/);
  });

  it('runs the contact step after the booking is saved and cannot fail it', () => {
    expect(sql.indexOf('INSERT INTO public.contacts')).toBeGreaterThan(sql.indexOf('INSERT INTO public.calendar_events'));
    expect(sql).toMatch(/EXCEPTION WHEN others THEN\s+RAISE WARNING 'confirm_booking: contact step skipped/);
  });
});

describe('PR-031 owner email in book-slot', () => {
  it('looks up the owner and emails them, escaping visitor text', () => {
    expect(fn).toMatch(/admin\.auth\.admin\.getUserById\(ownerId\)/);
    expect(fn).toMatch(/to: \[ownerEmail\]/);
    expect(fn).toMatch(/\$\{esc\(bookerName\)\}/);
    expect(fn).toMatch(/\$\{esc\(bookerNotes\)\}/);
    expect(fn).not.toMatch(/\$\{bookerNotes\}<|>\$\{bookerName\}</);
  });

  it('still emails the visitor and reports both results', () => {
    expect(fn).toMatch(/to: \[email\]/);
    expect(fn).toMatch(/return json\(\{ ok: true, request, emailSent, ownerNotified \}\)/);
  });

  it('never returns the owner address to the visitor', () => {
    expect(fn).not.toMatch(/json\([^)]*ownerEmail/);
  });
});
