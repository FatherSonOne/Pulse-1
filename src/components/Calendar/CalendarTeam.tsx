/**
 * CalendarTeam — Calendar Cockpit PR 5, the Team scene.
 *
 * Left: the team calendars the user belongs to, plus "New calendar".
 * Right: the selected calendar with its members (the creator can add
 * workspace members and remove them; a member can leave) and the next 7 days
 * of events on it, mine and teammates'.
 *
 * Access follows PR-104 ("See only"): every member reads every event on the
 * calendar; only an event's creator can change it. Teammates' events open in
 * the normal detail view with a SEE ONLY note instead of Edit / Delete.
 *
 * Deliberately untouched: the free-time finder and member busy overlays in
 * useCalendarTeam (a separate, local "teams" feature still gated off).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, UserMinus, Users } from 'lucide-react';
import {
  type TeamCalendar,
  type TeamCalendarMember,
  addMember,
  createTeamCalendar,
  getCalendarMembers,
  removeMember,
} from '../../services/sharedCalendarService';
import { type WorkspaceMember, workspaceService } from '../../services/workspaceService';
import { getCurrentWorkspaceId } from '../../services/ai/getWorkspaceId';
import type { CalendarEvent } from '../../types';
import { fmtDay, fmtTime } from './needsYou';
import { type PersonLabel, addableMembers, personLabel, sortMembers, teamCalendarEvents } from './teamCalendar';

const CAL_COLORS = ['#f43f5e', '#ec4899', '#8b5cf6', '#6366f1', '#3b82f6', '#0ea5e9', '#10b981', '#f59e0b'];

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join('') || '?';

type Mode = { kind: 'view' } | { kind: 'create' };

export interface CalendarTeamProps {
  calendars: TeamCalendar[];
  events: CalendarEvent[];
  currentUserId: string;
  onOpenEvent: (event: CalendarEvent) => void;
  /** Reload team calendars and teammates' events in Calendar. */
  onChanged: () => void | Promise<void>;
  isMobile: boolean;
}

export default function CalendarTeam({ calendars, events, currentUserId, onOpenEvent, onChanged, isMobile }: CalendarTeamProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'view' });
  const [members, setMembers] = useState<TeamCalendarMember[]>([]);
  const [workspace, setWorkspace] = useState<WorkspaceMember[]>([]);
  const [addId, setAddId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  // Create form
  const [name, setName] = useState('');
  const [color, setColor] = useState(CAL_COLORS[0]);

  const selected = calendars.find(c => c.id === selectedId) ?? (isMobile ? null : calendars[0] ?? null);
  const isCreator = !!selected && selected.created_by === currentUserId;

  useEffect(() => {
    const ws = getCurrentWorkspaceId();
    if (!ws) return;
    workspaceService.getMembers(ws).then(setWorkspace).catch(() => setWorkspace([]));
  }, []);

  const loadMembers = useCallback(async (calendarId: string) => {
    try {
      setMembers(await getCalendarMembers(calendarId));
    } catch (err) {
      setMembers([]);
      setError((err as Error).message || 'Could not load members.');
    }
  }, []);

  useEffect(() => {
    setError(null); setAddId(''); setConfirmLeave(false);
    if (selected) void loadMembers(selected.id); else setMembers([]);
  }, [selected?.id, loadMembers]); // eslint-disable-line react-hooks/exhaustive-deps

  const people = useMemo(() => {
    const m = new Map<string, PersonLabel>();
    workspace.forEach(w => m.set(w.user_id, { name: w.name ?? '', email: w.email }));
    return m;
  }, [workspace]);

  const now = useMemo(() => new Date(), []);
  const upcoming = useMemo(
    () => (selected ? teamCalendarEvents(events, selected.id, now, 7) : []),
    [events, selected, now],
  );
  const sortedMembers = useMemo(() => sortMembers(members, people, currentUserId), [members, people, currentUserId]);
  const canAdd = useMemo(() => addableMembers(workspace, members), [workspace, members]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true); setError(null);
    try {
      const cal = await createTeamCalendar(name.trim(), color, [], undefined, getCurrentWorkspaceId() ?? undefined);
      await onChanged();
      setSelectedId(cal.id);
      setMode({ kind: 'view' });
      setName('');
    } catch (err) {
      setError((err as Error).message || 'Could not create the calendar.');
    } finally { setBusy(false); }
  }

  async function add() {
    if (!selected || !addId) return;
    setBusy(true); setError(null);
    try {
      await addMember(selected.id, addId, 'editor');
      setAddId('');
      await loadMembers(selected.id);
      await onChanged();
    } catch (err) {
      setError((err as Error).message || 'Could not add that person.');
    } finally { setBusy(false); }
  }

  async function remove(userId: string) {
    if (!selected) return;
    setBusy(true); setError(null);
    try {
      await removeMember(selected.id, userId);
      if (userId === currentUserId) {
        setSelectedId(null);
      } else {
        await loadMembers(selected.id);
      }
      await onChanged();
    } catch (err) {
      setError((err as Error).message || 'Could not remove that person.');
    } finally { setBusy(false); setConfirmLeave(false); }
  }

  const list = (
    <div className="cal-ny-queue cal-bk-list">
      <section className="cal-ny-group">
        <div className="cal-bk-head">
          <h3 className="cal-ny-group-head">Team calendars · {calendars.length}</h3>
          <button type="button" className="cal-ny-btn-ghost cal-bk-new" onClick={() => setMode({ kind: 'create' })}>
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />New calendar
          </button>
        </div>
        {calendars.map(c => (
          <button
            key={c.id}
            type="button"
            className={`cal-ny-row${selected?.id === c.id && mode.kind === 'view' ? ' is-selected' : ''}`}
            onClick={() => { setSelectedId(c.id); setMode({ kind: 'view' }); }}
          >
            <span className="cal-team-dot" style={{ backgroundColor: c.color }} aria-hidden="true" />
            <span className="cal-ny-row-text">
              <span className="cal-ny-row-title">{c.name}</span>
              <span className="cal-ny-row-meta">{c.created_by === currentUserId ? 'You own it' : 'Member'}{c.description ? ` · ${c.description}` : ''}</span>
            </span>
          </button>
        ))}
        {calendars.length === 0 && (
          <p className="cal-bk-empty">No team calendars yet. Create one and add teammates, and everyone on it sees its events.</p>
        )}
      </section>
    </div>
  );

  const detail = mode.kind === 'create' ? (
    <div className="cal-bk-detail">
      {isMobile && (
        <button type="button" className="cal-ny-btn-ghost cal-bk-back" onClick={() => setMode({ kind: 'view' })}>← All calendars</button>
      )}
      <h2 className="cal-detail-title">New team calendar</h2>
      <form className="cal-team-form" onSubmit={e => void create(e)}>
        <label className="cal-ny-group-head" htmlFor="team-cal-name">Name</label>
        <input
          id="team-cal-name"
          className="cal-team-input"
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder="Design team"
          autoFocus
        />
        <span className="cal-ny-group-head">Colour</span>
        <div className="cal-team-colors" role="radiogroup" aria-label="Calendar colour">
          {CAL_COLORS.map(c => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={color === c}
              aria-label={c}
              className={`cal-team-swatch${color === c ? ' is-on' : ''}`}
              style={{ backgroundColor: c }}
              onClick={() => setColor(c)}
            />
          ))}
        </div>
        <p className="cal-bk-desc">You can add people from your workspace once it exists. Everyone on it can see its events; only each event's creator can change one.</p>
        {error && <p className="cal-bk-error" role="alert">{error}</p>}
        <div className="cal-bk-actions">
          <button type="submit" className="cal-ny-btn" disabled={busy || !name.trim()}>Create calendar</button>
          <button type="button" className="cal-ny-btn-ghost" onClick={() => setMode({ kind: 'view' })}>Cancel</button>
        </div>
      </form>
    </div>
  ) : selected ? (
    <div className="cal-bk-detail">
      {isMobile && (
        <button type="button" className="cal-ny-btn-ghost cal-bk-back" onClick={() => setSelectedId(null)}>← All calendars</button>
      )}
      <div className="cal-detail-meta">
        <span className="cal-detail-pill">{isCreator ? 'Owner' : 'Member'}</span>
        <span className="cal-detail-pill">{members.length} {members.length === 1 ? 'member' : 'members'}</span>
        <span className="cal-detail-pill">{upcoming.length} next 7 days</span>
      </div>
      <h2 className="cal-detail-title cal-team-title">
        <span className="cal-team-dot" style={{ backgroundColor: selected.color }} aria-hidden="true" />
        {selected.name}
      </h2>
      <p className="cal-bk-desc">Everyone here sees every event on this calendar. Only an event's creator can change it.</p>

      <section className="cal-team-section">
        <h3 className="cal-ny-group-head">Members · {members.length}</h3>
        {sortedMembers.map(m => {
          const label = personLabel(m.user_id, people, currentUserId);
          const email = people.get(m.user_id)?.email;
          const isSelf = m.user_id === currentUserId;
          return (
            <div key={m.user_id} className="cal-team-member">
              <span className="cal-bk-avatar" aria-hidden="true">{initials(label)}</span>
              <span className="cal-ny-row-text">
                <span className="cal-ny-row-title">{label}</span>
                <span className="cal-ny-row-meta">{m.role === 'owner' ? 'Owner' : 'Member'}{email ? ` · ${email}` : ''}</span>
              </span>
              {isCreator && !isSelf && (
                <button type="button" className="cal-ny-btn-ghost" disabled={busy} onClick={() => void remove(m.user_id)} aria-label={`Remove ${label}`}>
                  <UserMinus className="w-3.5 h-3.5" aria-hidden="true" />Remove
                </button>
              )}
            </div>
          );
        })}
        {isCreator && (
          <div className="cal-team-add">
            {canAdd.length > 0 ? (
              <>
                <select className="cal-team-input" value={addId} onChange={e => setAddId(e.target.value)} aria-label="Add a workspace member">
                  <option value="">Add someone from your workspace…</option>
                  {canAdd.map(w => <option key={w.user_id} value={w.user_id}>{w.name || w.email || 'Teammate'}</option>)}
                </select>
                <button type="button" className="cal-ny-btn" disabled={busy || !addId} onClick={() => void add()}>Add</button>
              </>
            ) : (
              <p className="cal-bk-empty">Everyone in your workspace is already on this calendar.</p>
            )}
          </div>
        )}
      </section>

      <section className="cal-team-section">
        <h3 className="cal-ny-group-head">Next 7 days · {upcoming.length}</h3>
        {upcoming.map(e => (
          <button key={e.id} type="button" className="cal-bk-row" onClick={() => onOpenEvent(e)}>
            <span className="cal-bk-avatar" aria-hidden="true">{initials(e.readOnly ? personLabel(e.ownerId ?? '', people, currentUserId) : 'You')}</span>
            <span className="cal-ny-row-text">
              <span className="cal-ny-row-title">{e.title}</span>
              <span className="cal-ny-row-meta">{fmtDay(e.start)} · {e.allDay ? 'All day' : fmtTime(e.start)} · {e.readOnly ? personLabel(e.ownerId ?? '', people, currentUserId) : 'You'}</span>
            </span>
            {e.readOnly && <span className="cal-bk-state">See only</span>}
          </button>
        ))}
        {upcoming.length === 0 && (
          <p className="cal-bk-empty">Nothing on this calendar in the next 7 days. Pick it under Calendar when you create an event.</p>
        )}
      </section>

      {error && <p className="cal-bk-error" role="alert">{error}</p>}

      {!isCreator && (
        <div className="cal-bk-actions">
          <div className="flex-1" />
          {confirmLeave ? (
            <span className="cal-bk-confirm">
              Leave {selected.name}? You stop seeing its events.
              <button type="button" className="cal-bk-danger" disabled={busy} onClick={() => void remove(currentUserId)}>Leave</button>
              <button type="button" className="cal-ny-btn-ghost" onClick={() => setConfirmLeave(false)}>Stay</button>
            </span>
          ) : (
            <button type="button" className="cal-ny-btn-ghost" onClick={() => setConfirmLeave(true)}>Leave calendar</button>
          )}
        </div>
      )}
    </div>
  ) : (
    <div className="cal-ny-empty">
      <Users className="w-6 h-6" aria-hidden="true" />
      <div className="cal-ny-empty-title">{calendars.length === 0 ? 'Share a calendar with your team' : 'No calendar selected'}</div>
      {calendars.length === 0 && (
        <button type="button" className="cal-ny-btn" onClick={() => setMode({ kind: 'create' })}>New team calendar</button>
      )}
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
