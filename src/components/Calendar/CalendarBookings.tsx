/**
 * CalendarBookings — Calendar Cockpit PR 4, the Bookings scene.
 *
 * Left: the owner's booking pages (Live / Off), new bookings from the last
 * 7 days and earlier bookings. Right: the selected page as a key/value
 * detail with Copy link, Edit (new), Preview, Turn on/off and Delete (now
 * confirmed). Create and edit use the shared BookingPageForm.
 *
 * Deliberately left out until PR-032 / PR-103 are fixed: a preview of the
 * slots a visitor sees, because the public page does not yet subtract busy
 * time or honour the page timezone.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Link2, Plus } from 'lucide-react';
import {
  type BookingPage,
  deleteBookingPage,
  getMyBookingPages,
  getRecentBookingsForOwner,
  updateBookingPage,
} from '../../services/bookingPageService';
import type { CalendarEvent } from '../../types';
import { BookingPageForm } from './BookingPageForm';
import { type RecentBooking, fmtDay, fmtTime } from './needsYou';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEK = 7 * 24 * 60 * 60 * 1000;

function to12h(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(2000, 0, 1, h, m);
  return fmtTime(d);
}

/** "Monday to Friday", "Tue, Thu", or "No days set". */
export function describeDays(days: number[]): string {
  const sorted = Array.from(new Set(days)).sort((a, b) => a - b);
  if (sorted.length === 0) return 'No days set';
  const contiguous = sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1);
  if (contiguous && sorted.length >= 3) return `${DAY_NAMES[sorted[0]]} to ${DAY_NAMES[sorted[sorted.length - 1]]}`;
  return sorted.map(d => DAY_SHORT[d]).join(', ');
}

export function describeHours(page: BookingPage): string {
  const w = page.availability_windows ?? [];
  if (w.length === 0) return 'No hours set';
  const distinct = Array.from(new Set(w.map(x => `${x.start}-${x.end}`)));
  if (distinct.length > 1) return 'Different hours by day';
  return `${to12h(w[0].start)} to ${to12h(w[0].end)}`;
}

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join('') || '?';

type Mode = { kind: 'view' } | { kind: 'create' } | { kind: 'edit'; page: BookingPage };

export interface CalendarBookingsProps {
  events: CalendarEvent[];
  onOpenEvent: (event: CalendarEvent) => void;
  isMobile: boolean;
  /** Reports page and new-booking counts for the masthead and tab. */
  onCounts?: (counts: { pages: number; newBookings: number }) => void;
}

export default function CalendarBookings({ events, onOpenEvent, isMobile, onCounts }: CalendarBookingsProps) {
  const [pages, setPages] = useState<BookingPage[]>([]);
  const [bookings, setBookings] = useState<RecentBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'view' });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [p, b] = await Promise.allSettled([getMyBookingPages(), getRecentBookingsForOwner(new Date(0))]);
    if (p.status === 'fulfilled') setPages(p.value);
    if (b.status === 'fulfilled') setBookings(b.value);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const now = Date.now();
  const recent = useMemo(() => bookings.filter(b => now - new Date(b.created_at).getTime() < WEEK), [bookings, now]);
  const earlier = useMemo(() => bookings.filter(b => now - new Date(b.created_at).getTime() >= WEEK), [bookings, now]);

  useEffect(() => { onCounts?.({ pages: pages.length, newBookings: recent.length }); }, [pages.length, recent.length, onCounts]);

  const selected = pages.find(p => p.id === selectedId) ?? (isMobile ? null : pages[0] ?? null);

  useEffect(() => { setConfirmDelete(false); setCopied(false); setError(null); }, [selected?.id]);

  const eventById = useMemo(() => new Map(events.map(e => [e.id, e])), [events]);
  const bookingCount = (pageId: string) => bookings.filter(b => b.page_id === pageId).length;

  async function toggleActive(page: BookingPage) {
    setBusy(true); setError(null);
    try {
      await updateBookingPage(page.id, { is_active: !page.is_active });
      setPages(prev => prev.map(p => (p.id === page.id ? { ...p, is_active: !page.is_active } : p)));
    } catch (err) {
      setError((err as Error).message || 'Could not update the page.');
    } finally { setBusy(false); }
  }

  async function remove(page: BookingPage) {
    setBusy(true); setError(null);
    try {
      await deleteBookingPage(page.id);
      setPages(prev => prev.filter(p => p.id !== page.id));
      setSelectedId(null);
    } catch (err) {
      setError((err as Error).message || 'Could not delete the page.');
    } finally { setBusy(false); setConfirmDelete(false); }
  }

  function copyLink(page: BookingPage) {
    navigator.clipboard?.writeText(`${window.location.origin}/book/${page.slug}`).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  const bookingRow = (b: RecentBooking, isNew: boolean) => {
    const ev = b.event_id ? eventById.get(b.event_id) : undefined;
    const start = new Date(b.proposed_start);
    return (
      <button
        key={b.id}
        type="button"
        className="cal-bk-row"
        onClick={() => ev && onOpenEvent(ev)}
        disabled={!ev}
        title={ev ? 'Open the event' : 'The event for this booking is not in your calendar'}
      >
        <span className="cal-bk-avatar" aria-hidden="true">{initials(b.booker_name)}</span>
        <span className="cal-ny-row-text">
          <span className="cal-ny-row-title">{b.booker_name} · {b.page_title}</span>
          <span className="cal-ny-row-meta">{fmtDay(start)} · {fmtTime(start)}{b.booker_notes ? ` · ${b.booker_notes}` : ''}</span>
        </span>
        {!isNew && <span className="cal-bk-state">{start.getTime() < now ? 'Done' : 'Upcoming'}</span>}
      </button>
    );
  };

  const list = (
    <div className="cal-ny-queue cal-bk-list">
      <section className="cal-ny-group">
        <div className="cal-bk-head">
          <h3 className="cal-ny-group-head">Booking pages · {pages.length}</h3>
          <button type="button" className="cal-ny-btn-ghost cal-bk-new" onClick={() => setMode({ kind: 'create' })}>
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />New page
          </button>
        </div>
        {pages.map(p => (
          <button
            key={p.id}
            type="button"
            className={`cal-ny-row${selected?.id === p.id && mode.kind === 'view' ? ' is-selected' : ''}`}
            onClick={() => { setSelectedId(p.id); setMode({ kind: 'view' }); }}
          >
            <Link2 className="cal-ny-row-icon" aria-hidden="true" />
            <span className="cal-ny-row-text">
              <span className="cal-ny-row-title">{p.title} · {p.duration_minutes} min</span>
              <span className="cal-ny-row-meta">/book/{p.slug} · {describeDays((p.availability_windows ?? []).map(w => w.day))}</span>
            </span>
            <span className={`cal-bk-pill${p.is_active ? ' is-live' : ''}`}>{p.is_active ? 'Live' : 'Off'}</span>
          </button>
        ))}
        {!loading && pages.length === 0 && (
          <p className="cal-bk-empty">No booking pages yet. Create one to let others schedule time with you.</p>
        )}
      </section>

      {recent.length > 0 && (
        <section className="cal-ny-group">
          <h3 className="cal-ny-group-head">New bookings · {recent.length}</h3>
          {recent.map(b => bookingRow(b, true))}
        </section>
      )}
      {earlier.length > 0 && (
        <section className="cal-ny-group">
          <h3 className="cal-ny-group-head">Earlier · {earlier.length}</h3>
          {earlier.map(b => bookingRow(b, false))}
        </section>
      )}
    </div>
  );

  const detail = mode.kind === 'create' ? (
    <div className="cal-bk-detail">
      <h2 className="cal-detail-title">New booking page</h2>
      <div className="cal-bk-form">
        <BookingPageForm
          onSaved={p => { setPages(prev => [p, ...prev]); setSelectedId(p.id); setMode({ kind: 'view' }); }}
          onCancel={() => setMode({ kind: 'view' })}
        />
      </div>
    </div>
  ) : mode.kind === 'edit' ? (
    <div className="cal-bk-detail">
      <h2 className="cal-detail-title">Edit {mode.page.title}</h2>
      <div className="cal-bk-form">
        <BookingPageForm
          page={mode.page}
          onSaved={p => { setPages(prev => prev.map(x => (x.id === p.id ? p : x))); setMode({ kind: 'view' }); }}
          onCancel={() => setMode({ kind: 'view' })}
        />
      </div>
    </div>
  ) : selected ? (
    <div className="cal-bk-detail">
      {isMobile && (
        <button type="button" className="cal-ny-btn-ghost cal-bk-back" onClick={() => setSelectedId(null)}>← All pages</button>
      )}
      <div className="cal-detail-meta">
        <span className={`cal-bk-pill${selected.is_active ? ' is-live' : ''}`}>{selected.is_active ? 'Live' : 'Off'}</span>
        <span className="cal-detail-pill">{selected.duration_minutes} min</span>
        <span className="cal-detail-pill">{bookingCount(selected.id)} {bookingCount(selected.id) === 1 ? 'booking' : 'bookings'}</span>
      </div>
      <h2 className="cal-detail-title">{selected.title}</h2>
      <div className="cal-bk-link">
        <span className="cal-ny-mono cal-bk-url">{window.location.host}/book/{selected.slug}</span>
        <button type="button" className="cal-ny-btn-ghost" onClick={() => copyLink(selected)}>
          {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      {selected.description && <p className="cal-bk-desc">{selected.description}</p>}

      <dl className="cal-bk-kv">
        <dt>Days</dt><dd>{describeDays((selected.availability_windows ?? []).map(w => w.day))}</dd>
        <dt>Hours</dt><dd>{describeHours(selected)}</dd>
        <dt>Length</dt><dd>{selected.duration_minutes} minutes</dd>
        <dt>Buffer</dt>
        <dd>{selected.buffer_before || selected.buffer_after
          ? `${selected.buffer_before} min before, ${selected.buffer_after} min after`
          : 'None'}</dd>
        <dt>Video</dt><dd>{selected.video_type === 'none' ? 'No video link' : selected.video_type === 'pulse' ? 'Pulse meeting' : selected.video_type[0].toUpperCase() + selected.video_type.slice(1)}</dd>
        <dt>Timezone</dt><dd>{selected.timezone === 'local' ? "The visitor's own clock (no fixed timezone)" : selected.timezone}</dd>
      </dl>

      {error && <p className="cal-bk-error" role="alert">{error}</p>}

      <div className="cal-bk-actions">
        <button type="button" className="cal-ny-btn" onClick={() => setMode({ kind: 'edit', page: selected })}>Edit page</button>
        <a className="cal-ny-btn-ghost cal-bk-a" href={`/book/${selected.slug}`} target="_blank" rel="noopener noreferrer">
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />Preview public page
        </a>
        <button type="button" className="cal-ny-btn-ghost" disabled={busy} onClick={() => void toggleActive(selected)}>
          {selected.is_active ? 'Turn off' : 'Turn on'}
        </button>
        <div className="flex-1" />
        {confirmDelete ? (
          <span className="cal-bk-confirm">
            Delete this page and its link?
            <button type="button" className="cal-bk-danger" disabled={busy} onClick={() => void remove(selected)}>Delete</button>
            <button type="button" className="cal-ny-btn-ghost" onClick={() => setConfirmDelete(false)}>Keep</button>
          </span>
        ) : (
          <button type="button" className="cal-ny-btn-ghost" onClick={() => setConfirmDelete(true)}>Delete</button>
        )}
      </div>
    </div>
  ) : (
    <div className="cal-ny-empty">
      <Link2 className="w-6 h-6" aria-hidden="true" />
      <div className="cal-ny-empty-title">{loading ? 'Loading booking pages…' : 'No booking page selected'}</div>
    </div>
  );

  if (isMobile) {
    const showDetail = mode.kind !== 'view' || !!selected;
    return <div className="cal-ny cal-ny-phone">{showDetail ? detail : list}</div>;
  }

  return (
    <div className="cal-bk">
      {list}
      {detail}
    </div>
  );
}
