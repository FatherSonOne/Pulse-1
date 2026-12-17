/**
 * teamCalendar.ts — pure helpers for the Team scene (Calendar Cockpit PR 5).
 *
 * Team calendars are rows in team_calendars + team_calendar_members. Events
 * join a team calendar through calendar_events.team_calendar_id. Since
 * PR-104, members can read every event on a calendar they belong to, and
 * only an event's creator can change it ("See only").
 *
 * In the client:
 *  - my own events on a team calendar keep calendarId 'user' and carry
 *    team_calendar_id;
 *  - teammates' events arrive through dataService.getTeamCalendarEvents with
 *    readOnly = true, ownerId = their user id and calendarId = the team id.
 */
import type { CalendarEvent } from '../../types';
import type { TeamCalendarMember } from '../../services/sharedCalendarService';

const DAY = 24 * 60 * 60 * 1000;

export interface PersonLabel {
  name: string;
  email?: string;
}

/** True when the event belongs to the given team calendar (mine or a teammate's). */
export function isOnTeamCalendar(e: CalendarEvent, calendarId: string): boolean {
  return e.team_calendar_id === calendarId || (!!e.readOnly && e.calendarId === calendarId);
}

/** Live events on a team calendar that end after `now` and start within `days`, sorted. */
export function teamCalendarEvents(
  events: CalendarEvent[],
  calendarId: string,
  now: Date,
  days = 7,
): CalendarEvent[] {
  const end = now.getTime() + days * DAY;
  const seen = new Set<string>();
  return events
    .filter(e =>
      isOnTeamCalendar(e, calendarId) &&
      !e.deleted_at && e.event_status !== 'cancelled' &&
      e.end.getTime() > now.getTime() && e.start.getTime() <= end,
    )
    .filter(e => (seen.has(e.id) ? false : (seen.add(e.id), true)))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Display name for a member: "You", a workspace name, an email, or "Teammate". */
export function personLabel(
  userId: string,
  people: Map<string, PersonLabel>,
  currentUserId: string,
): string {
  if (userId === currentUserId) return 'You';
  const p = people.get(userId);
  return p?.name || p?.email || 'Teammate';
}

/** Owners first, then by display name. */
export function sortMembers(
  members: TeamCalendarMember[],
  people: Map<string, PersonLabel>,
  currentUserId: string,
): TeamCalendarMember[] {
  const rank = (m: TeamCalendarMember) => (m.role === 'owner' ? 0 : 1);
  return [...members].sort((a, b) =>
    rank(a) - rank(b) ||
    personLabel(a.user_id, people, currentUserId).localeCompare(personLabel(b.user_id, people, currentUserId)),
  );
}

/** Workspace people who are not on the calendar yet, by name. */
export function addableMembers<T extends { user_id: string; name?: string; email?: string }>(
  workspace: T[],
  members: TeamCalendarMember[],
): T[] {
  const on = new Set(members.map(m => m.user_id));
  return workspace
    .filter(w => !on.has(w.user_id))
    .sort((a, b) => (a.name || a.email || '').localeCompare(b.name || b.email || ''));
}
