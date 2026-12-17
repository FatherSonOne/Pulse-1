import React from 'react';
import { AlertTriangle, CalendarPlus, Clock, ExternalLink, Pen, Plus, Settings, Star, Users, Wand2 } from 'lucide-react';
import { Contact } from '../../types';
import { GoogleCalendar } from '../../services/googleCalendarService';
import { ViewMode, Team } from './calendarTypes';
import { SharedCalendarPanel } from './SharedCalendarPanel';

interface FreeTimeSlot {
  start: Date;
  end: Date;
  dayLabel: string;
}

interface CalendarSidebarProps {
  sidebarRef: React.RefObject<HTMLDivElement>;
  sidebarWidth: number;
  handleMouseDown: (e: React.MouseEvent) => void;
  isResizing: boolean;

  // Calendar visibility
  visibleCalendars: Set<string>;
  toggleCalendarVisibility: (id: string) => void;

  // Google calendars
  googleConnected: boolean;
  googleCalendars: GoogleCalendar[];
  calendarColors: Record<string, string>;
  colorPickerOpenFor: string | null;
  setColorPickerOpenFor: (id: string | null) => void;
  setCalendarColor: (id: string, color: string) => void;
  lastSynced: Date | null;
  syncError: string | null;
  setShowCreateCalendarModal: (v: boolean) => void;

  // Navigation
  onNavigateToIntegrations?: () => void;

  // Team
  teams: Team[];
  selectedTeam: Team | null;
  selectedTeamId: string;
  setSelectedTeamId: (v: string) => void;
  teamMembers: Contact[];
  setShowTeamModal: (v: boolean) => void;
  openEditTeam: (team: Team) => void;

  // Overlay
  viewMode: ViewMode;
  overlayMemberIds: Set<string>;
  setOverlayMemberIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  /** When false (#134), the simulated busy-time overlay toggle is hidden. */
  teamBusyOverlayEnabled: boolean;

  // Invite
  setInviteContact: (v: Contact) => void;
  setShowInviteModal: (v: boolean) => void;

  // Free time
  showFreeTimeFinder: boolean;
  setShowFreeTimeFinder: React.Dispatch<React.SetStateAction<boolean>>;
  freeTimeSlots: FreeTimeSlot[];
  setNewEventDate: (v: string) => void;
  setNewEventTime: (v: string) => void;
  setShowEventModal: (v: boolean) => void;
}

export const CalendarSidebar: React.FC<CalendarSidebarProps> = ({
  sidebarRef, sidebarWidth, handleMouseDown, isResizing,
  visibleCalendars, toggleCalendarVisibility,
  googleConnected, googleCalendars, calendarColors, colorPickerOpenFor, setColorPickerOpenFor, setCalendarColor,
  lastSynced, syncError, setShowCreateCalendarModal,
  onNavigateToIntegrations,
  teams, selectedTeam, selectedTeamId, setSelectedTeamId, teamMembers, setShowTeamModal, openEditTeam,
  viewMode, overlayMemberIds, setOverlayMemberIds, teamBusyOverlayEnabled,
  setInviteContact, setShowInviteModal,
  showFreeTimeFinder, setShowFreeTimeFinder, freeTimeSlots,
  setNewEventDate, setNewEventTime, setShowEventModal,
}) => {
  // User-pickable calendar accent palette.
  // Excludes the two brand-reserved hexes per DESIGN.md:
  //   #f43f5e (rose-pulse) — coral is AI signal only (Coral-As-Signal Rule)
  //   #10b981 (status-decided) — status hue (Status-Stays-Status Rule)
  // Pulse keeps 10 generic accents that don't conflict with reserved roles.
  const CAL_PALETTE = [
    '#ef4444', '#f97316', '#eab308', '#22c55e',
    '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899',
    '#6b7280', '#0ea5e9',
  ];

  return (
    <div
      ref={sidebarRef}
      style={{ width: `${sidebarWidth}px`, minWidth: '160px', maxWidth: '400px' }}
      className="bg-(--pulse-canvas-soft) dark:bg-(--pulse-surface)/30 border-r border-(--pulse-border) p-3 lg:p-4 overflow-y-auto hidden lg:flex flex-col relative shrink-0"
    >
      {/* Resize Handle */}
      <div
        onMouseDown={handleMouseDown}
        className={`absolute right-0 top-0 bottom-0 w-2 cursor-col-resize transition ${isResizing ? 'bg-(--pulse-rose-glow)' : 'bg-transparent hover:bg-(--pulse-rose-soft)'}`}
      />

      {/* My Calendars */}
      <div className="mb-4 lg:mb-6">
        <h3 className="text-[10px] lg:text-xs font-bold text-zinc-400 uppercase tracking-widest mb-2 lg:mb-3">My Calendars</h3>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-xs lg:text-sm text-(--pulse-ink-2) cursor-pointer group">
            <input
              type="checkbox"
              checked={visibleCalendars.has('user')}
              onChange={() => toggleCalendarVisibility('user')}
              className="w-3.5 h-3.5 lg:w-4 lg:h-4 rounded-sm border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 checked:bg-zinc-900 dark:checked:bg-white checked:border-transparent transition"
            />
            <span className="group-hover:text-zinc-900 dark:group-hover:text-white transition truncate">Local Events</span>
          </label>
        </div>
      </div>

      {/* Google Calendars */}
      {googleConnected && googleCalendars.length > 0 && (
        <div className="mb-4 lg:mb-6">
          <h3 className="text-[10px] lg:text-xs font-bold text-zinc-400 uppercase tracking-widest mb-2 lg:mb-3 flex items-center justify-between">
            <span className="flex items-center gap-1.5 truncate">
              <ExternalLink className="text-[8px] lg:text-[10px]" /> <span className="truncate">Google Calendars</span>
            </span>
            <button
              onClick={() => setShowCreateCalendarModal(true)}
              className="text-(--pulse-rose-bright) hover:text-(--pulse-rose) transition shrink-0"
              title="Create New Calendar"
            >
              <Plus className="text-[10px]" />
            </button>
          </h3>
          <div className="space-y-1">
            {googleCalendars.map(cal => {
              const dotColor = calendarColors[cal.id] || cal.backgroundColor || '#3b82f6';
              const isPickerOpen = colorPickerOpenFor === cal.id;
              return (
                <div key={cal.id} className="relative">
                  <div className="flex items-center gap-2 group">
                    <button
                      onClick={(e) => { e.stopPropagation(); setColorPickerOpenFor(isPickerOpen ? null : cal.id); }}
                      className="w-3 h-3 rounded-full shrink-0 ring-2 ring-transparent hover:ring-zinc-300 dark:hover:ring-zinc-600 transition focus:outline-hidden focus-visible:ring-(--pulse-rose)"
                      style={{ backgroundColor: dotColor }}
                      aria-label={`Change color for ${cal.summary}`}
                      title="Change calendar color"
                    />
                    <label className="flex items-center gap-1.5 flex-1 min-w-0 text-xs lg:text-sm text-(--pulse-ink-2) cursor-pointer">
                      <input
                        type="checkbox"
                        checked={visibleCalendars.has(cal.id)}
                        onChange={() => toggleCalendarVisibility(cal.id)}
                        className="w-3.5 h-3.5 rounded-sm border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 checked:border-transparent transition shrink-0"
                        style={{ accentColor: dotColor }}
                      />
                      <span className="group-hover:text-zinc-900 dark:group-hover:text-white transition truncate flex items-center gap-1">
                        {cal.primary && <Star className="text-amber-400 text-[8px] shrink-0" />}
                        <span className="truncate">{cal.summary}</span>
                      </span>
                    </label>
                  </div>
                  {isPickerOpen && (
                    <div
                      className="absolute left-0 top-6 z-20 p-2 bg-white dark:bg-zinc-800 border border-(--pulse-border-strong) rounded-xl shadow-xl grid grid-cols-6 gap-1.5"
                      onMouseDown={e => e.stopPropagation()}
                    >
                      {CAL_PALETTE.map(hex => (
                        <button
                          key={hex}
                          onClick={() => setCalendarColor(cal.id, hex)}
                          className={`w-5 h-5 rounded-full transition hover:scale-110 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-(--pulse-rose) ${dotColor === hex ? 'ring-2 ring-offset-1 ring-zinc-700 dark:ring-white' : ''}`}
                          style={{ backgroundColor: hex }}
                          aria-label={hex}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {lastSynced && (
            <p className="text-[9px] lg:text-[10px] text-zinc-400 mt-2 truncate">
              Last synced: {lastSynced.toLocaleTimeString()}
            </p>
          )}
          {syncError && (
            <p className="text-[9px] lg:text-[10px] text-red-500 mt-2 truncate">{syncError}</p>
          )}
        </div>
      )}

      {/* Google Calendar connect prompt */}
      {!googleConnected && (
        <div className="mb-8 p-4 bg-(--pulse-surface-raised) dark:bg-(--pulse-surface-raised)/50 rounded-xl border border-(--pulse-border-strong)">
          <div className="flex items-center gap-2 mb-2">
            <ExternalLink className="text-blue-500" />
            <span className="text-sm font-medium dark:text-white">Google Calendar</span>
          </div>
          <p className="text-xs text-(--pulse-ink-3) mb-3">
            Connect to sync your events and enable AI scheduling
          </p>
          <button
            onClick={() => { if (onNavigateToIntegrations) onNavigateToIntegrations(); }}
            className="w-full flex items-center justify-center gap-2 bg-(--pulse-surface) dark:bg-(--pulse-surface) border border-(--pulse-border-strong) rounded-lg px-3 py-2 text-sm font-medium text-(--pulse-ink-2) hover:bg-zinc-50 dark:hover:bg-zinc-800 transition shadow-xs"
          >
            <Settings className="text-sm" />
            Connect in Settings
          </button>
          {syncError && (
            <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-2 flex items-center gap-1">
              <AlertTriangle />
              {syncError}
            </p>
          )}
        </div>
      )}

      {/* Team Calendars */}
      <SharedCalendarPanel
        visibleCalendars={visibleCalendars}
        toggleCalendarVisibility={toggleCalendarVisibility}
      />

      {/* Team Section */}
      <div className="flex-1">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-widest">Invite groups</h3>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowTeamModal(true)}
              className="text-(--pulse-rose-bright) hover:text-(--pulse-rose) transition"
              title="New invite group"
            >
              <Plus className="text-[10px]" />
            </button>
            {selectedTeam && teams.length > 1 && (
              <button
                onClick={() => openEditTeam(selectedTeam)}
                className="text-zinc-400 hover:text-zinc-600 transition"
                title="Edit invite group"
              >
                <Pen className="text-[10px]" />
              </button>
            )}
          </div>
        </div>

        {/* Team Selector Dropdown */}
        {teams.length > 1 && (
          <select
            aria-label="Select team"
            value={selectedTeamId}
            onChange={(e) => setSelectedTeamId(e.target.value)}
            className="w-full mb-4 bg-white dark:bg-zinc-800 border border-(--pulse-border-strong) rounded-lg px-3 py-2 text-sm outline-hidden focus:ring-2 focus:ring-(--pulse-rose) focus:border-(--pulse-rose) transition"
          >
            {teams.map(team => (
              <option key={team.id} value={team.id}>{team.name}</option>
            ))}
          </select>
        )}

        <div className="space-y-2">
          {teamMembers.length === 0 ? (
            <div className="text-center py-4">
              <Users className="text-zinc-300 dark:text-zinc-600 text-2xl mb-2" />
              <p className="text-xs text-zinc-500">Group the contacts you often invite</p>
              <button
                onClick={() => openEditTeam(selectedTeam!)}
                className="text-xs text-(--pulse-rose-text) hover:text-(--pulse-rose-deep) mt-2"
              >
                Add contacts
              </button>
            </div>
          ) : (
            <>
              {teamMembers.map(contact => {
                const overlayOn = overlayMemberIds.has(contact.id);
                return (
                  <div key={contact.id} className="flex items-center gap-2 text-sm text-(--pulse-ink-2) group p-2 rounded-lg hover:bg-white dark:hover:bg-zinc-800 transition">
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <div className={`w-6 h-6 rounded-full ${contact.avatarColor} shrink-0 flex items-center justify-center text-white text-xs font-bold`}>
                        {contact.name.charAt(0)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <span className="group-hover:text-zinc-900 dark:group-hover:text-white truncate block transition">{contact.name}</span>
                        <span className="text-[10px] text-zinc-400 truncate block">{contact.email}</span>
                      </div>
                    </div>
                    {teamBusyOverlayEnabled && (viewMode === 'week' || viewMode === 'day') && (
                      <button
                        onClick={() => setOverlayMemberIds(prev => {
                          const next = new Set(prev);
                          if (next.has(contact.id)) next.delete(contact.id);
                          else next.add(contact.id);
                          return next;
                        })}
                        aria-label={overlayOn ? `Hide ${contact.name}'s schedule` : `Show ${contact.name}'s schedule`}
                        title={overlayOn ? `Hide ${contact.name}'s schedule` : `Show ${contact.name}'s schedule`}
                        className={`w-6 h-6 shrink-0 flex items-center justify-center rounded-md border transition ${
                          overlayOn
                            ? `${contact.avatarColor} border-transparent text-white`
                            : 'border-zinc-300 dark:border-zinc-600 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200'
                        }`}
                      >
                        <i className={`fa-solid ${overlayOn ? 'fa-eye' : 'fa-eye-slash'} text-[10px]`} aria-hidden="true" />
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setInviteContact(contact);
                        setShowInviteModal(true);
                      }}
                      className="opacity-0 group-hover:opacity-100 w-7 h-7 flex items-center justify-center rounded-lg bg-(--pulse-rose) text-white hover:bg-(--pulse-rose-deep) transition shrink-0"
                      title="Schedule meeting with this contact"
                    >
                      <CalendarPlus className="text-[10px]" />
                    </button>
                  </div>
                );
              })}

              {/* Free-time finder — coral active state aligns with the
                  system's coral-as-signal rule (active selection), no
                  emerald-island chrome. */}
              {teamMembers.length > 0 && (viewMode === 'week' || viewMode === 'day') && (
                <button
                  onClick={() => setShowFreeTimeFinder(f => !f)}
                  className={`mt-1 w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-medium transition ${
                    showFreeTimeFinder
                      ? 'bg-(--pulse-rose-soft) text-(--pulse-rose-text) border border-(--pulse-rose-glow)'
                      : 'border border-transparent text-(--pulse-ink-3) hover:bg-white dark:hover:bg-zinc-800 hover:text-zinc-700 dark:hover:text-white'
                  }`}
                >
                  <Clock className="text-[10px]" />
                  Find free time
                </button>
              )}

              {showFreeTimeFinder && (viewMode === 'week' || viewMode === 'day') && (
                <div className="mt-2 border border-(--pulse-border) rounded-xl overflow-hidden">
                  <div className="px-3 py-2 bg-(--pulse-canvas-soft) dark:bg-(--pulse-surface) border-b border-(--pulse-border) flex items-center gap-2">
                    <Wand2 className="w-3 h-3 text-zinc-500" />
                    <span className="font-mono text-[10px] tracking-widest uppercase font-semibold text-zinc-500">
                      Available slots
                    </span>
                  </div>
                  {freeTimeSlots.length === 0 ? (
                    <div className="px-3 py-3 text-xs text-(--pulse-ink-3) text-center">
                      No free slots found this {viewMode === 'week' ? 'week' : 'day'}
                    </div>
                  ) : (
                    <div className="divide-y divide-(--pulse-border) max-h-40 overflow-y-auto">
                      {freeTimeSlots.map((slot, i) => {
                        const fmt = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
                        const dur = Math.round((slot.end.getTime() - slot.start.getTime()) / 60000);
                        return (
                          <button
                            key={i}
                            className="w-full text-left px-3 py-2 hover:bg-(--pulse-canvas-soft) dark:hover:bg-(--pulse-surface) transition group"
                            title="Click to create an event in this slot"
                            onClick={() => {
                              setNewEventDate(slot.start.toISOString().split('T')[0]);
                              setNewEventTime(slot.start.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
                              setShowEventModal(true);
                            }}
                          >
                            <div className="text-[11px] font-medium text-(--pulse-ink-2) group-hover:text-(--pulse-rose-text) transition">
                              {fmt(slot.start)} – {fmt(slot.end)}
                            </div>
                            <div className="text-[10px] text-(--pulse-ink-3)">
                              {slot.dayLabel} · {dur} min
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
