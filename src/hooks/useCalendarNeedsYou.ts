/**
 * useCalendarNeedsYou — Calendar Cockpit PR 3.
 *
 * Builds the "Needs you" queue from the events Calendar already holds plus
 * two small owner-only reads (pending RSVPs on the user's own events, and
 * bookings on the user's pages from the last 7 days). Drive times come from
 * useCalendarTravelBuffers and only run while the scene is open, because
 * they call the maps services (cached).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CalendarEvent } from '../types';
import { useCalendarTravelBuffers } from './useCalendarTravelBuffers';
import { getPendingRSVPsForEvents, type RSVPRecord } from '../services/rsvpService';
import { getRecentBookingsForOwner } from '../services/bookingPageService';
import {
  NEEDS_YOU_STORAGE_KEY,
  type NeedsYouItem,
  type NeedsYouMarks,
  type RecentBooking,
  bookingItems,
  findConflicts,
  findTightDrives,
  groupPendingReplies,
  pruneMarks,
  readMarks,
  snoozeUntil,
  upcomingTimedEvents,
  visibleItems,
} from '../components/Calendar/needsYou';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function loadMarks(): NeedsYouMarks {
  try {
    return pruneMarks(readMarks(window.localStorage.getItem(NEEDS_YOU_STORAGE_KEY)), Date.now());
  } catch {
    return { done: {}, snoozed: {} };
  }
}

export interface UseCalendarNeedsYou {
  items: NeedsYouItem[];
  loading: boolean;
  markDone: (key: string) => void;
  snooze: (key: string) => void;
  refresh: () => void;
}

export function useCalendarNeedsYou(events: CalendarEvent[], active: boolean, userId: string): UseCalendarNeedsYou {
  const [marks, setMarks] = useState<NeedsYouMarks>(loadMarks);
  const [pending, setPending] = useState<RSVPRecord[]>([]);
  const [bookings, setBookings] = useState<RecentBooking[]>([]);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);

  // Re-evaluate once a minute so passed items drop out.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const window14 = useMemo(() => upcomingTimedEvents(events, now, 14), [events, now]);
  const window3 = useMemo(() => upcomingTimedEvents(events, now, 3), [events, now]);
  const buffers = useCalendarTravelBuffers(active ? window3 : []);

  const ownEventIds = useMemo(
    () => window14.filter(e => UUID_RE.test(e.id)).map(e => e.id).sort().join(','),
    [window14],
  );

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    setLoading(true);
    const ids = ownEventIds ? ownEventIds.split(',') : [];
    Promise.allSettled([
      getPendingRSVPsForEvents(ids),
      getRecentBookingsForOwner(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)),
    ]).then(([rsvps, recent]) => {
      if (cancelled) return;
      if (rsvps.status === 'fulfilled') setPending(rsvps.value);
      else console.error('Needs you: could not load RSVPs', rsvps.reason);
      if (recent.status === 'fulfilled') setBookings(recent.value);
      else console.error('Needs you: could not load bookings', recent.reason);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [userId, ownEventIds, tick]);

  const items = useMemo(() => {
    const all: NeedsYouItem[] = [
      ...findConflicts(window14),
      ...findTightDrives(window3, buffers),
      ...groupPendingReplies(window14, pending),
      ...bookingItems(bookings, events),
    ];
    all.sort((a, b) => a.at.getTime() - b.at.getTime());
    return visibleItems(all, marks, now.getTime());
  }, [window14, window3, buffers, pending, bookings, events, marks, now]);

  const persist = useCallback((next: NeedsYouMarks) => {
    try { window.localStorage.setItem(NEEDS_YOU_STORAGE_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  }, []);

  const markDone = useCallback((key: string) => {
    setMarks(prev => persist({ ...prev, done: { ...prev.done, [key]: Date.now() } }));
  }, [persist]);

  const snooze = useCallback((key: string) => {
    setMarks(prev => persist({ ...prev, snoozed: { ...prev.snoozed, [key]: snoozeUntil(new Date()) } }));
  }, [persist]);

  const refresh = useCallback(() => setTick(t => t + 1), []);

  return { items, loading, markDone, snooze, refresh };
}
