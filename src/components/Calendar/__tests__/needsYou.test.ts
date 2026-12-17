import { describe, it, expect } from 'vitest';
import type { CalendarEvent } from '../../../types';
import {
  conflictMoves,
  findConflicts,
  findTightDrives,
  groupPendingReplies,
  pruneMarks,
  readMarks,
  snoozeUntil,
  travelMoves,
  upcomingTimedEvents,
  visibleItems,
} from '../needsYou';
import type { RSVPRecord } from '../../../services/rsvpService';

// Tue 15 Dec 2026, local time
const at = (h: number, m = 0, dayOffset = 0) => new Date(2026, 11, 15 + dayOffset, h, m);
const ev = (id: string, start: Date, end: Date, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id, title: id, start, end, color: '', calendarId: 'user', allDay: false, type: 'event', ...extra,
});

describe('upcomingTimedEvents', () => {
  it('keeps timed, live events in the window, sorted', () => {
    const now = at(8);
    const list = upcomingTimedEvents([
      ev('b', at(10), at(11)),
      ev('a', at(9), at(10)),
      ev('allday', at(0), at(23), { allDay: true }),
      ev('past', at(6), at(7)),
      ev('gone', at(12), at(13), { deleted_at: '2026-12-14' }),
      ev('cancel', at(12), at(13), { event_status: 'cancelled' }),
      ev('far', at(9, 0, 20), at(10, 0, 20)),
      ev('teammate', at(10), at(11), { readOnly: true }),
    ], now, 14);
    expect(list.map(e => e.id)).toEqual(['a', 'b']);
  });
});

describe('findConflicts', () => {
  it('finds every overlapping pair, not only neighbours', () => {
    const list = upcomingTimedEvents([
      ev('long', at(9), at(12)),
      ev('mid', at(10), at(10, 30)),
      ev('late', at(11, 30), at(12, 30)),
    ], at(8), 1);
    const c = findConflicts(list);
    expect(c.map(x => `${x.other.id}>${x.event.id}:${x.overlapMinutes}`)).toEqual([
      'long>mid:30',
      'long>late:30',
    ]);
  });

  it('skips cross-provider duplicates (same title and start)', () => {
    const list = [ev('Standup', at(9), at(9, 15)), { ...ev('Standup', at(9), at(9, 15)), id: 'dup' }];
    expect(findConflicts(list)).toHaveLength(0);
  });

  it('does not flag back-to-back events', () => {
    expect(findConflicts([ev('a', at(9), at(10)), ev('b', at(10), at(11))])).toHaveLength(0);
  });
});

describe('findTightDrives', () => {
  it('keeps tight and late, drops comfortable and overnight pairs', () => {
    const events = [ev('x', at(9), at(10)), ev('y', at(11), at(12)), ev('z', at(13), at(14)), ev('n', at(9, 0, 1), at(10, 0, 1))];
    const buffers = new Map([
      ['x', { driveMinutes: 30, gapMinutes: 20, severity: 'late' as const, fromTitle: 'w' }],
      ['y', { driveMinutes: 10, gapMinutes: 60, severity: 'comfortable' as const, fromTitle: 'x' }],
      ['z', { driveMinutes: 50, gapMinutes: 60, severity: 'tight' as const, fromTitle: 'y' }],
      ['n', { driveMinutes: 30, gapMinutes: 1100, severity: 'late' as const, fromTitle: 'z' }],
    ]);
    expect(findTightDrives(events, buffers).map(i => i.event.id)).toEqual(['x', 'z']);
  });
});

describe('groupPendingReplies', () => {
  it('groups pending invitees under the event', () => {
    const r = (id: string, event_id: string, status: RSVPRecord['status'] = 'pending'): RSVPRecord => ({
      id, event_id, user_id: null, email: `${id}@x.org`, name: null, status, responded_at: null, notes: null, created_at: '',
    });
    const items = groupPendingReplies([ev('e1', at(9), at(10)), ev('e2', at(11), at(12))], [r('a', 'e1'), r('b', 'e1'), r('c', 'e2', 'accepted')]);
    expect(items).toHaveLength(1);
    expect(items[0].pending).toHaveLength(2);
    expect(items[0].key).toBe('reply:e1:2');
  });
});

describe('marks', () => {
  it('reads bad storage safely', () => {
    expect(readMarks('not json')).toEqual({ done: {}, snoozed: {} });
    expect(readMarks(null)).toEqual({ done: {}, snoozed: {} });
  });

  it('hides done and snoozed items until the snooze runs out', () => {
    const items = findConflicts([ev('a', at(9), at(10)), ev('b', at(9, 30), at(10, 30)), ev('c', at(9, 45), at(11))]);
    expect(items).toHaveLength(3);
    const now = at(8).getTime();
    const marks = { done: { [items[0].key]: now }, snoozed: { [items[1].key]: now + 1000 } };
    expect(visibleItems(items, marks, now)).toHaveLength(1);
    expect(visibleItems(items, marks, now + 2000)).toHaveLength(2);
    expect(pruneMarks(marks, now + 2000).snoozed).toEqual({});
  });

  it('snoozes until 8 AM the next day', () => {
    const until = new Date(snoozeUntil(at(22, 30)));
    expect(until.getDate()).toBe(16);
    expect(until.getHours()).toBe(8);
  });
});

describe('moves', () => {
  it('offers right-after and a later free day for a conflict, skipping busy slots', () => {
    const all = [ev('Board prep', at(14), at(15)), ev('Northwind', at(14, 30), at(15)), ev('busy-wed', at(14, 30, 1), at(15, 0, 1))];
    const [c] = findConflicts(all);
    const moves = conflictMoves(c, all);
    expect(moves[0].start).toEqual(at(15));
    // Wed 16 is busy at 14:30, so the next weekday is Thu 17
    expect(moves[1].start).toEqual(at(14, 30, 2));
  });

  it('starts the arriving event late enough to drive there', () => {
    const all = [ev('a', at(9), at(10)), ev('b', at(10, 15), at(11))];
    const [t] = findTightDrives(all, new Map([['b', { driveMinutes: 30, gapMinutes: 15, severity: 'late' as const, fromTitle: 'a' }]]));
    const [m] = travelMoves(t, all);
    // short by 15 + 10 margin = 25 min -> 10:40, rounded up to 10:45
    expect(m.start).toEqual(at(10, 45));
    expect(m.end).toEqual(at(11, 30));
  });
});
