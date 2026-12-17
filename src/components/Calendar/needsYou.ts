/**
 * needsYou.ts — Calendar Cockpit PR 3.
 *
 * Pure helpers that turn calendar data into the "Needs you" queue:
 * overlapping events, drives that don't fit the gap, invitees who haven't
 * replied to the user's events, and new bookings on the user's pages.
 * No I/O here; the hook (useCalendarNeedsYou) loads the data and the
 * component renders it. Kept pure so it can be unit-tested.
 */
import type { CalendarEvent } from '../../types';
import type { BufferInfo } from '../../hooks/useCalendarTravelBuffers';
import type { RSVPRecord } from '../../services/rsvpService';
import type { BookingRequest } from '../../services/bookingPageService';

export type NeedsYouKind = 'conflict' | 'travel' | 'reply' | 'booking';

export type RecentBooking = BookingRequest & { page_title: string; page_slug: string };

interface NeedsYouBase {
  /** Stable key for done/snooze. Changes when the underlying problem changes. */
  key: string;
  kind: NeedsYouKind;
  /** The event the focal pane shows. */
  event: CalendarEvent | null;
  /** Sort time (the moment the problem bites). */
  at: Date;
}

export interface ConflictItem extends NeedsYouBase {
  kind: 'conflict';
  event: CalendarEvent;
  other: CalendarEvent;
  overlapMinutes: number;
}
export interface TravelItem extends NeedsYouBase {
  kind: 'travel';
  event: CalendarEvent;
  info: BufferInfo;
}
export interface ReplyItem extends NeedsYouBase {
  kind: 'reply';
  event: CalendarEvent;
  pending: RSVPRecord[];
}
export interface BookingItem extends NeedsYouBase {
  kind: 'booking';
  booking: RecentBooking;
}
export type NeedsYouItem = ConflictItem | TravelItem | ReplyItem | BookingItem;

export const NEEDS_YOU_GROUPS: ReadonlyArray<{ kind: NeedsYouKind; label: string }> = [
  { kind: 'conflict', label: 'Conflicts' },
  { kind: 'travel', label: 'Tight drives' },
  { kind: 'reply', label: 'No reply yet' },
  { kind: 'booking', label: 'New bookings' },
];

const DAY = 24 * 60 * 60 * 1000;

const isLive = (e: CalendarEvent) =>
  !e.deleted_at && e.event_status !== 'cancelled';

/** Timed, live events that start between `now` and `now + days`. */
export function upcomingTimedEvents(events: CalendarEvent[], now: Date, days: number): CalendarEvent[] {
  const end = now.getTime() + days * DAY;
  return events
    // Teammates' read-only team-calendar events are theirs to resolve, not mine.
    .filter(e => isLive(e) && !e.readOnly && !e.allDay && e.end.getTime() > now.getTime() && e.start.getTime() <= end)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

/**
 * Every pair of overlapping timed events in the window. Pairs with the same
 * title and start are skipped: those are cross-provider duplicates, which the
 * existing sync-conflict banner already handles.
 */
export function findConflicts(events: CalendarEvent[]): ConflictItem[] {
  const out: ConflictItem[] = [];
  for (let i = 0; i < events.length; i++) {
    const a = events[i];
    for (let j = i + 1; j < events.length; j++) {
      const b = events[j];
      if (b.start.getTime() >= a.end.getTime()) break; // sorted by start
      if (a.title.trim().toLowerCase() === b.title.trim().toLowerCase() && a.start.getTime() === b.start.getTime()) continue;
      const overlap = Math.min(a.end.getTime(), b.end.getTime()) - b.start.getTime();
      if (overlap <= 0) continue;
      out.push({
        kind: 'conflict',
        key: `conflict:${a.id}:${b.id}:${a.start.getTime()}:${b.start.getTime()}`,
        event: b,
        other: a,
        overlapMinutes: Math.round(overlap / 60_000),
        at: b.start,
      });
    }
  }
  return out;
}

export function findTightDrives(events: CalendarEvent[], buffers: Map<string, BufferInfo>): TravelItem[] {
  const out: TravelItem[] = [];
  for (const e of events) {
    const info = buffers.get(e.id);
    if (!info || info.severity === 'comfortable') continue;
    // Pairs across midnight are not a drive problem.
    if (info.gapMinutes > 12 * 60) continue;
    out.push({ kind: 'travel', key: `travel:${e.id}:${e.start.getTime()}`, event: e, info, at: e.start });
  }
  return out;
}

export function groupPendingReplies(events: CalendarEvent[], pending: RSVPRecord[]): ReplyItem[] {
  const byEvent = new Map<string, RSVPRecord[]>();
  for (const r of pending) {
    if (r.status !== 'pending') continue;
    const list = byEvent.get(r.event_id) ?? [];
    list.push(r);
    byEvent.set(r.event_id, list);
  }
  const out: ReplyItem[] = [];
  for (const e of events) {
    const list = byEvent.get(e.id);
    if (!list?.length) continue;
    out.push({ kind: 'reply', key: `reply:${e.id}:${list.length}`, event: e, pending: list, at: e.start });
  }
  return out;
}

export function bookingItems(bookings: RecentBooking[], events: CalendarEvent[]): BookingItem[] {
  const byId = new Map(events.map(e => [e.id, e]));
  return bookings.map(b => ({
    kind: 'booking' as const,
    key: `booking:${b.id}`,
    booking: b,
    event: (b.event_id && byId.get(b.event_id)) || null,
    at: new Date(b.proposed_start),
  }));
}

// ─── Done / snooze (kept per device) ─────────────────────────────────────────

export interface NeedsYouMarks {
  done: Record<string, number>;
  snoozed: Record<string, number>; // key -> until (ms)
}

export const NEEDS_YOU_STORAGE_KEY = 'pulse.calendar.needsYou.v1';

export function readMarks(raw: string | null): NeedsYouMarks {
  try {
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      return {
        done: parsed.done && typeof parsed.done === 'object' ? parsed.done : {},
        snoozed: parsed.snoozed && typeof parsed.snoozed === 'object' ? parsed.snoozed : {},
      };
    }
  } catch { /* fall through */ }
  return { done: {}, snoozed: {} };
}

/** Drop marks older than 30 days and snoozes that have run out. */
export function pruneMarks(marks: NeedsYouMarks, now: number): NeedsYouMarks {
  const done: Record<string, number> = {};
  for (const [k, t] of Object.entries(marks.done)) if (now - t < 30 * DAY) done[k] = t;
  const snoozed: Record<string, number> = {};
  for (const [k, t] of Object.entries(marks.snoozed)) if (t > now) snoozed[k] = t;
  return { done, snoozed };
}

/** Snoozed items come back at 8 AM the next day. */
export function snoozeUntil(now: Date): number {
  const d = new Date(now);
  d.setDate(d.getDate() + 1);
  d.setHours(8, 0, 0, 0);
  return d.getTime();
}

export function visibleItems(items: NeedsYouItem[], marks: NeedsYouMarks, now: number): NeedsYouItem[] {
  return items.filter(i => !marks.done[i.key] && !((marks.snoozed[i.key] ?? 0) > now));
}

// ─── Moves ───────────────────────────────────────────────────────────────────

export interface ProposedMove {
  event: CalendarEvent;
  start: Date;
  end: Date;
  label: string;
  detail: string;
}

const overlapsAny = (start: Date, end: Date, events: CalendarEvent[], skipId: string) =>
  events.some(e => e.id !== skipId && isLive(e) && !e.allDay && start < e.end && end > e.start);

const roundUpTo15 = (d: Date) => {
  const r = new Date(d);
  const m = r.getMinutes();
  const add = (15 - (m % 15)) % 15;
  r.setMinutes(m + add, 0, 0);
  return r;
};

/**
 * For a conflict, offer to move the later event to right after the earlier
 * one ends, and to the same time on the next free weekday. Only slots that
 * are free in the user's own calendar are offered.
 */
export function conflictMoves(item: ConflictItem, all: CalendarEvent[]): ProposedMove[] {
  const ev = item.event;
  const dur = ev.end.getTime() - ev.start.getTime();
  const moves: ProposedMove[] = [];

  const after = roundUpTo15(item.other.end);
  const afterEnd = new Date(after.getTime() + dur);
  if (after.getDate() === ev.start.getDate() && afterEnd.getHours() <= 20 && !overlapsAny(after, afterEnd, all, ev.id)) {
    moves.push({ event: ev, start: after, end: afterEnd, label: `Move "${ev.title}" to ${fmtTime(after)}`, detail: `Right after "${item.other.title}" ends` });
  }

  for (let d = 1; d <= 7 && moves.length < 2; d++) {
    const s = new Date(ev.start.getTime() + d * DAY);
    if (s.getDay() === 0 || s.getDay() === 6) continue;
    const e = new Date(s.getTime() + dur);
    if (!overlapsAny(s, e, all, ev.id)) {
      moves.push({ event: ev, start: s, end: e, label: `Move "${ev.title}" to ${fmtDay(s)} ${fmtTime(s)}`, detail: 'Same time, your calendar is free' });
    }
  }
  return moves;
}

/** For a tight drive, offer to start the arriving event late enough to get there. */
export function travelMoves(item: TravelItem, all: CalendarEvent[]): ProposedMove[] {
  const ev = item.event;
  const shortBy = Math.max(0, item.info.driveMinutes - item.info.gapMinutes) + 10;
  const start = roundUpTo15(new Date(ev.start.getTime() + shortBy * 60_000));
  const end = new Date(start.getTime() + (ev.end.getTime() - ev.start.getTime()));
  if (overlapsAny(start, end, all, ev.id)) return [];
  return [{ event: ev, start, end, label: `Start "${ev.title}" at ${fmtTime(start)}`, detail: `Leaves ${item.info.driveMinutes} min to drive plus a 10 min margin` }];
}

// ─── Formatting ──────────────────────────────────────────────────────────────

export function fmtTime(d: Date): string {
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: d.getMinutes() ? '2-digit' : undefined });
}
export function fmtDay(d: Date): string {
  // "Tue 15" (toLocaleDateString gives "15 Tue" for this option set)
  return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${d.getDate()}`;
}
export function itemTitle(item: NeedsYouItem): string {
  switch (item.kind) {
    case 'conflict': return `${item.other.title} ↔ ${item.event.title}`;
    case 'travel': return `${item.info.driveMinutes} min drive to ${item.event.title}`;
    case 'reply': return item.event.title;
    case 'booking': return `${item.booking.booker_name} booked ${item.booking.page_title}`;
  }
}
export function itemMeta(item: NeedsYouItem): string {
  const when = `${fmtDay(item.at)} · ${fmtTime(item.at)}`;
  switch (item.kind) {
    case 'conflict': return `${when} · ${item.overlapMinutes} min overlap`;
    case 'travel': return `${when} · ${item.info.gapMinutes} min gap`;
    case 'reply': return `${when} · ${item.pending.length} not replied`;
    case 'booking': return `${when} · /book/${item.booking.page_slug}`;
  }
}
