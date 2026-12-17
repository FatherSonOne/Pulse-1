import { describe, expect, it } from 'vitest';
import type { CalendarEvent } from '../../../types';
import type { TeamCalendarMember } from '../../../services/sharedCalendarService';
import { addableMembers, isOnTeamCalendar, personLabel, sortMembers, teamCalendarEvents } from '../teamCalendar';

const at = (h: number, dayOffset = 0) => new Date(2026, 11, 15 + dayOffset, h);
const ev = (id: string, start: Date, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id, title: id, start, end: new Date(start.getTime() + 3600_000), color: '', calendarId: 'user', allDay: false, type: 'event', ...extra,
});
const mem = (user_id: string, role: TeamCalendarMember['role'] = 'editor'): TeamCalendarMember =>
  ({ calendar_id: 'T', user_id, role, joined_at: '2026-12-01' });

describe('team calendar helpers', () => {
  it('matches my own team events and teammates\u2019 read-only events', () => {
    expect(isOnTeamCalendar(ev('mine', at(9), { team_calendar_id: 'T' }), 'T')).toBe(true);
    expect(isOnTeamCalendar(ev('theirs', at(9), { readOnly: true, calendarId: 'T' }), 'T')).toBe(true);
    expect(isOnTeamCalendar(ev('private', at(9)), 'T')).toBe(false);
    expect(isOnTeamCalendar(ev('other', at(9), { team_calendar_id: 'X' }), 'T')).toBe(false);
  });

  it('lists the next 7 days on one calendar, live only, sorted, deduped', () => {
    const list = teamCalendarEvents([
      ev('b', at(14), { team_calendar_id: 'T' }),
      ev('a', at(10), { readOnly: true, calendarId: 'T', ownerId: 'u2' }),
      ev('a', at(10), { readOnly: true, calendarId: 'T', ownerId: 'u2' }),
      ev('past', at(6), { team_calendar_id: 'T' }),
      ev('far', at(10, 9), { team_calendar_id: 'T' }),
      ev('gone', at(11), { team_calendar_id: 'T', deleted_at: '2026-12-14' }),
      ev('cancel', at(11), { team_calendar_id: 'T', event_status: 'cancelled' }),
      ev('private', at(11)),
    ], 'T', at(8), 7);
    expect(list.map(e => e.id)).toEqual(['a', 'b']);
  });

  it('labels people and sorts owners first', () => {
    const people = new Map([['u2', { name: 'Ana Ruiz' }], ['u3', { name: '', email: 'b@x.org' }]]);
    expect(personLabel('me', people, 'me')).toBe('You');
    expect(personLabel('u3', people, 'me')).toBe('b@x.org');
    expect(personLabel('zz', people, 'me')).toBe('Teammate');
    const sorted = sortMembers([mem('u3'), mem('u2'), mem('me', 'owner')], people, 'me');
    expect(sorted.map(m => m.user_id)).toEqual(['me', 'u2', 'u3']);
  });

  it('offers only workspace people not already on the calendar', () => {
    const ws = [{ user_id: 'u2', name: 'Ana' }, { user_id: 'u4', name: 'Cy' }, { user_id: 'u5', email: 'b@x.org' }];
    expect(addableMembers(ws, [mem('u2')]).map(w => w.user_id)).toEqual(['u5', 'u4']);
  });
});
