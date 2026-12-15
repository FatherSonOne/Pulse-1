/**
 * CalendarNeedsYou — Calendar Cockpit PR 3, the "Needs you" scene.
 *
 * Desktop: three panes. Queue grouped by kind | focal event detail (the same
 * renderEventDetail body as the rail and modal) | resolve block with moves
 * the user can apply, plus the rest of that day.
 * Phone: the queue only; the selected row expands with its resolve block and
 * an "Open event" button that opens the usual event modal.
 *
 * Moves are applied through Calendar's handleEventReschedule, so they get the
 * same undo toast, persistence and rollback as a drag in the grid.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { AlertTriangle, Car, CheckCircle2, Link2, MailQuestion } from 'lucide-react';
import type { CalendarEvent } from '../../types';
import {
  NEEDS_YOU_GROUPS,
  type NeedsYouItem,
  type NeedsYouKind,
  type ProposedMove,
  conflictMoves,
  fmtDay,
  fmtTime,
  itemMeta,
  itemTitle,
  travelMoves,
} from './needsYou';

export interface CalendarNeedsYouProps {
  items: NeedsYouItem[];
  loading: boolean;
  selectedKey: string | null;
  onSelect: (item: NeedsYouItem) => void;
  onDone: (key: string) => void;
  onSnooze: (key: string) => void;
  onApplyMove: (move: ProposedMove) => void;
  /** Opens the regular event detail (modal on phone). */
  onOpenEvent: (event: CalendarEvent) => void;
  /** Focal pane body for the selected item's event (desktop). */
  renderFocal: () => React.ReactNode;
  allEvents: CalendarEvent[];
  isMobile: boolean;
  /** Registers J/K/E/S handling with Calendar's keyboard handler. */
  keyHandlerRef: React.MutableRefObject<((key: string) => boolean) | null>;
}

const KIND_ICON: Record<NeedsYouKind, React.ComponentType<{ className?: string }>> = {
  conflict: AlertTriangle,
  travel: Car,
  reply: MailQuestion,
  booking: Link2,
};

const minutes = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 60_000);
const durLabel = (e: CalendarEvent) => {
  const m = minutes(e.start, e.end);
  return m >= 60 && m % 60 === 0 ? `${m / 60}h` : m > 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};

function ResolveBlock({ item, allEvents, onApplyMove, onDone }: {
  item: NeedsYouItem;
  allEvents: CalendarEvent[];
  onApplyMove: (m: ProposedMove) => void;
  onDone: (key: string) => void;
}) {
  const moves = useMemo<ProposedMove[]>(() => {
    if (item.kind === 'conflict') return conflictMoves(item, allEvents);
    if (item.kind === 'travel') return travelMoves(item, allEvents);
    return [];
  }, [item, allEvents]);

  let summary: React.ReactNode;
  switch (item.kind) {
    case 'conflict':
      summary = <>“{item.other.title}” and “{item.event.title}” overlap by {item.overlapMinutes} min on {fmtDay(item.at)}.</>;
      break;
    case 'travel':
      summary = <>“{item.info.fromTitle}” ends {item.info.gapMinutes} min before “{item.event.title}”, and the drive takes about {item.info.driveMinutes} min.</>;
      break;
    case 'reply':
      summary = <>{item.pending.length === 1 ? '1 invitee has' : `${item.pending.length} invitees have`} not answered yet.</>;
      break;
    case 'booking':
      summary = <>{item.booking.booker_name} booked “{item.booking.page_title}” for {fmtDay(item.at)} at {fmtTime(item.at)}.</>;
      break;
  }

  return (
    <div className="cal-ny-ai">
      <div className="cal-ny-ai-chip"><span className="cal-ny-ai-dot" aria-hidden="true" />Pulse AI · Resolve</div>
      <p className="cal-ny-ai-summary">{summary}</p>

      {item.kind === 'reply' && (
        <ul className="cal-ny-people">
          {item.pending.map(p => (
            <li key={p.id}><span className="cal-ny-people-name">{p.name || p.email}</span>{p.name && <span className="cal-ny-mono">{p.email}</span>}</li>
          ))}
        </ul>
      )}
      {item.kind === 'booking' && (
        <dl className="cal-ny-kv">
          <dt>Email</dt><dd>{item.booking.booker_email}</dd>
          {item.booking.booker_notes && (<><dt>Notes</dt><dd>{item.booking.booker_notes}</dd></>)}
          <dt>Booked</dt><dd>{fmtDay(new Date(item.booking.created_at))} · {fmtTime(new Date(item.booking.created_at))}</dd>
        </dl>
      )}

      {moves.map((m, i) => (
        <div key={`${m.start.getTime()}`} className="cal-ny-option">
          <span className="cal-ny-option-tag">Option {i + 1}</span>
          <div className="cal-ny-option-body">
            <div className="cal-ny-option-label">{m.label}</div>
            <div className="cal-ny-option-detail">{m.detail}</div>
          </div>
          <button type="button" className="cal-ny-btn" onClick={() => { onApplyMove(m); onDone(item.key); }}>Apply</button>
        </div>
      ))}
      {(item.kind === 'conflict' || item.kind === 'travel') && moves.length === 0 && (
        <p className="cal-ny-ai-note">No free slot nearby in your calendar. Open the event to move it by hand.</p>
      )}

      <div className="cal-ny-ai-actions">
        <button type="button" className="cal-ny-btn-ghost" onClick={() => onDone(item.key)}>
          {item.kind === 'booking' || item.kind === 'reply' ? 'Mark seen' : 'Dismiss'}
        </button>
      </div>
    </div>
  );
}

export default function CalendarNeedsYou({
  items, loading, selectedKey, onSelect, onDone, onSnooze, onApplyMove, onOpenEvent,
  renderFocal, allEvents, isMobile, keyHandlerRef,
}: CalendarNeedsYouProps) {
  const selected = items.find(i => i.key === selectedKey) ?? null;
  const listRef = useRef<HTMLDivElement>(null);

  // Keep a selection on desktop so the focal pane is never blank.
  useEffect(() => {
    if (!isMobile && !selected && items.length > 0) onSelect(items[0]);
  }, [isMobile, selected, items, onSelect]);

  // J/K move, E done, S snooze (wired through Calendar's key handler).
  useEffect(() => {
    keyHandlerRef.current = (key: string) => {
      const idx = selected ? items.indexOf(selected) : -1;
      switch (key) {
        case 'j': case 'J': case 'ArrowDown':
          if (items.length) onSelect(items[Math.min(items.length - 1, idx + 1)]);
          return true;
        case 'k': case 'K': case 'ArrowUp':
          if (items.length) onSelect(items[Math.max(0, idx - 1)]);
          return true;
        case 'e': case 'E':
          if (selected) onDone(selected.key);
          return true;
        case 's': case 'S':
          if (selected) onSnooze(selected.key);
          return true;
        case 'Enter':
          if (selected?.event) onOpenEvent(selected.event);
          return true;
        default:
          return false;
      }
    };
    return () => { keyHandlerRef.current = null; };
  }, [items, selected, onSelect, onDone, onSnooze, onOpenEvent, keyHandlerRef]);

  useEffect(() => {
    if (!selectedKey) return;
    listRef.current?.querySelector<HTMLElement>(`[data-ny-key="${CSS.escape(selectedKey)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedKey]);

  const around = useMemo(() => {
    if (!selected) return [];
    const d = selected.at;
    return allEvents
      .filter(e => !e.allDay && !e.deleted_at && e.start.toDateString() === d.toDateString())
      .sort((a, b) => a.start.getTime() - b.start.getTime())
      .slice(0, 8);
  }, [selected, allEvents]);

  if (items.length === 0) {
    return (
      <div className="cal-ny-empty">
        <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
        <div className="cal-ny-empty-title">{loading ? 'Checking your calendar…' : 'Nothing needs you'}</div>
        {!loading && <div className="cal-ny-mono">No overlaps, tight drives, unanswered invites or new bookings in the next two weeks</div>}
      </div>
    );
  }

  const queue = (
    <div className="cal-ny-queue" ref={listRef} role="listbox" aria-label="Needs you">
      {NEEDS_YOU_GROUPS.map(g => {
        const groupItems = items.filter(i => i.kind === g.kind);
        if (groupItems.length === 0) return null;
        const Icon = KIND_ICON[g.kind];
        return (
          <section key={g.kind} className="cal-ny-group">
            <h3 className="cal-ny-group-head">{g.label} · {groupItems.length}</h3>
            {groupItems.map(item => {
              const isSel = item.key === selectedKey;
              return (
                <div key={item.key}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSel}
                    data-ny-key={item.key}
                    className={`cal-ny-row${isSel ? ' is-selected' : ''}`}
                    onClick={() => onSelect(item)}
                  >
                    <Icon className={`cal-ny-row-icon cal-ny-tone-${item.kind}`} aria-hidden="true" />
                    <span className="cal-ny-row-text">
                      <span className="cal-ny-row-title">{itemTitle(item)}</span>
                      <span className="cal-ny-row-meta">{itemMeta(item)}</span>
                    </span>
                  </button>
                  {isMobile && isSel && (
                    <div className="cal-ny-inline">
                      <ResolveBlock item={item} allEvents={allEvents} onApplyMove={onApplyMove} onDone={onDone} />
                      <div className="cal-ny-inline-actions">
                        {item.event && <button type="button" className="cal-ny-btn" onClick={() => onOpenEvent(item.event!)}>Open event</button>}
                        <button type="button" className="cal-ny-btn-ghost" onClick={() => onSnooze(item.key)}>Snooze</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );

  if (isMobile) return <div className="cal-ny cal-ny-phone">{queue}</div>;

  return (
    <div className="cal-ny">
      {queue}

      <div className="cal-ny-focal">
        {selected?.event ? (
          <div className="cal-ny-focal-body">{renderFocal()}</div>
        ) : selected?.kind === 'booking' ? (
          <div className="cal-ny-focal-body cal-ny-focal-pad">
            <h2 className="cal-detail-title">{selected.booking.page_title}</h2>
            <div className="cal-detail-when">{fmtDay(selected.at)} · {fmtTime(selected.at)} · {selected.booking.booker_name}</div>
            <p className="cal-ny-ai-note">The calendar event for this booking isn't loaded here. It may have been deleted or moved.</p>
          </div>
        ) : null}
        {selected && (
          <div className="cal-ny-focal-foot">
            {selected.event && <button type="button" className="cal-ny-btn" onClick={() => onOpenEvent(selected.event!)}>Open in schedule</button>}
            <div className="flex-1" />
            <button type="button" className="cal-ny-key" onClick={() => onDone(selected.key)}><kbd>E</kbd>Done</button>
            <button type="button" className="cal-ny-key" onClick={() => onSnooze(selected.key)}><kbd>S</kbd>Snooze</button>
            <span className="cal-ny-key cal-ny-key-static"><kbd>J</kbd><kbd>K</kbd>Move</span>
          </div>
        )}
      </div>

      <aside className="cal-ny-side" aria-label="Resolve">
        {selected && <ResolveBlock item={selected} allEvents={allEvents} onApplyMove={onApplyMove} onDone={onDone} />}
        {around.length > 0 && selected && (
          <div className="cal-ny-around">
            <h3 className="cal-ny-group-head">{fmtDay(selected.at)} around it</h3>
            {around.map(e => (
              <button key={e.id} type="button" className="cal-ny-around-row" onClick={() => onOpenEvent(e)}>
                <span className={`cal-ny-around-dot${selected.event?.id === e.id ? ' is-focal' : ''}`} aria-hidden="true" />
                <span className="cal-ny-row-text">
                  <span className="cal-ny-around-title">{e.title}</span>
                  <span className="cal-ny-row-meta">{fmtTime(e.start)} · {durLabel(e)}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}
