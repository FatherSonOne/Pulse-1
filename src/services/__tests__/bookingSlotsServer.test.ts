/**
 * PR-032 / PR-103 guard: the public booking page must get its free times from
 * the server, and saving a booking must enforce the same rule.
 *
 * An anonymous visitor cannot read the owner's calendar, so any in-browser
 * slot calculation offers times that are already taken.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const rpc = vi.fn();
const from = vi.fn();
vi.mock('../supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: (...a: unknown[]) => from(...a) } }));

import { getAvailableSlots, localDayRange, browserTimeZone } from '../bookingPageService';

const root = join(__dirname, '..', '..', '..');
const migrationsDir = join(root, 'supabase', 'migrations');
const migrationFile = readdirSync(migrationsDir).find(f => f.endsWith('_pr032_booking_slots_server.sql'));
const sql = migrationFile ? readFileSync(join(migrationsDir, migrationFile), 'utf8') : '';
const code = sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');

describe('booking slots come from the server (PR-032)', () => {
  beforeEach(() => { rpc.mockReset(); from.mockReset(); });

  it('asks get_booking_slots for the visitor\'s local day and never reads calendar_events', async () => {
    rpc.mockResolvedValue({
      data: [
        { slot_start: '2027-01-04T15:00:00+00:00', slot_end: '2027-01-04T15:30:00+00:00' },
        { slot_start: '2027-01-04T14:00:00+00:00', slot_end: '2027-01-04T14:30:00+00:00' },
      ],
      error: null,
    });

    const slots = await getAvailableSlots('intro', '2027-01-04');

    expect(from).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
    const [name, args] = rpc.mock.calls[0] as [string, { p_slug: string; p_from: string; p_to: string }];
    expect(name).toBe('get_booking_slots');
    expect(args.p_slug).toBe('intro');
    const { from: dayStart, to: dayEnd } = localDayRange('2027-01-04');
    expect(args.p_from).toBe(dayStart.toISOString());
    expect(args.p_to).toBe(dayEnd.toISOString());

    expect(slots.map(s => s.start.toISOString())).toEqual([
      '2027-01-04T14:00:00.000Z',
      '2027-01-04T15:00:00.000Z',
    ]);
    expect(slots[0].end.toISOString()).toBe('2027-01-04T14:30:00.000Z');
  });

  it('offers nothing when the server call fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await getAvailableSlots('intro', '2027-01-04')).toEqual([]);
    spy.mockRestore();
  });

  it('offers nothing for a date that does not parse', async () => {
    expect(await getAvailableSlots('intro', 'not-a-date')).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('localDayRange covers one local day', () => {
    const { from: a, to: b } = localDayRange('2027-03-10');
    expect(a.getHours()).toBe(0);
    expect(b.getDate()).toBe(11);
    expect(b.getTime()).toBeGreaterThan(a.getTime());
  });

  it('browserTimeZone returns a real zone name, never "local"', () => {
    const tz = browserTimeZone();
    expect(tz).not.toBe('local');
    expect(tz.length).toBeGreaterThan(0);
  });
});

describe('booking slots migration (PR-032 / PR-103)', () => {
  it('exists', () => {
    expect(migrationFile).toBeDefined();
  });

  it('builds slots in the page time zone and removes busy times', () => {
    expect(code).toMatch(/CREATE OR REPLACE FUNCTION public\.get_booking_slots\(/);
    expect(code).toMatch(/AT TIME ZONE v_tz/);
    expect(code).toMatch(/FROM public\.calendar_events e/);
    expect(code).toMatch(/FROM public\.booking_requests r/);
    expect(code).toMatch(/v_cur > now\(\)/);
  });

  it('returns only start and end, so no event detail can leak', () => {
    expect(code).toMatch(/RETURNS TABLE \(slot_start timestamptz, slot_end timestamptz\)/);
  });

  it('confirm_booking refuses a time the page does not offer', () => {
    const confirm = code.slice(code.indexOf('FUNCTION public.confirm_booking('));
    expect(confirm).toMatch(/public\.get_booking_slots\(v_page\.slug, p_start/);
    expect(confirm.indexOf('get_booking_slots')).toBeLessThan(confirm.indexOf('INSERT INTO public.booking_requests'));
    expect(confirm).toMatch(/pg_advisory_xact_lock/);
  });

  it('replaces the "local" placeholder with a real zone', () => {
    expect(code).toMatch(/SET timezone = 'America\/New_York'\s+WHERE timezone IS NULL OR timezone = 'local'/);
  });

  it('the service no longer stores "local" for new pages', () => {
    const service = readFileSync(join(root, 'src', 'services', 'bookingPageService.ts'), 'utf8');
    expect(service).not.toMatch(/timezone:\s+config\.timezone \?\? 'local'/);
    expect(service).not.toMatch(/\.from\('calendar_events'\)/);
  });
});
