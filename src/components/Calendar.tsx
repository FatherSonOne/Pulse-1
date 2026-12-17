import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import toast from 'react-hot-toast';
import { pulseToast } from './toast/pulseToast';
import { Contact, CalendarEvent, Task } from '../types';
import { fetchCalendarEvents, fetchTasks, reauthorizeGoogle } from '../services/authService';
import { dataService } from '../services/dataService';
import { getMyTeamCalendars, type TeamCalendar } from '../services/sharedCalendarService';
import { googleCalendarService, GoogleCalendar } from '../services/googleCalendarService';
import { outlookCalendarService } from '../services/outlookCalendarService';
import { supabase } from '../services/supabase';
import { downloadICS } from '../services/calendarExportService';
import { expandRecurringEvent } from '../services/recurringEventService';
import { useFeatureFlag } from '../lib/featureFlags';
import { YearView, MonthView, WeekView, DayView, CalendarDateBar, formatCalendarRange, AgendaView, OverlayEvent } from './CalendarViews';
import { CalendarTimelineView } from './Calendar/CalendarTimelineView';
import { CalendarTodayView } from './Calendar/CalendarTodayView';
import DayDetailModal from './DayDetailModal';
import useSwipeGesture from '../hooks/useSwipeGesture';
import usePullToRefresh from '../hooks/usePullToRefresh';
import BottomSheet from './BottomSheet';
import PullToRefreshIndicator from './PullToRefreshIndicator';
import SuggestedEventsPanel from './SuggestedEventsPanel';
import PostMeetingPrompt from './PostMeetingPrompt';
import { postMeetingService, MeetingFollowUp as PostMeetingFollowUp } from '../services/postMeetingService';
import CustomEventTypesManager from './CustomEventTypesManager';
import { customEventTypesService } from '../services/customEventTypesService';
import { EventCreationModal } from './Calendar/EventCreationModal';
import { CalendarAIPanel } from './Calendar/CalendarAIPanel';
import { useRegisterCommands, Command as PaletteCommand } from '../contexts/CommandPaletteContext';
import ShortcutsHelp from './ShortcutsHelp';
import JumpToDate from './JumpToDate';
import ConflictResolutionBanner, { EventConflict, detectConflicts } from './ConflictResolutionBanner';
import CalendarNeedsYou from './Calendar/CalendarNeedsYou';
import CalendarBookings from './Calendar/CalendarBookings';
import CalendarTeam from './Calendar/CalendarTeam';
import type { NeedsYouItem, ProposedMove } from './Calendar/needsYou';
import { useCalendarNeedsYou } from '../hooks/useCalendarNeedsYou';
import { isOverlayOpen } from '../lib/overlayStack';
import './Calendar.css';
import { AlignLeft, AlertTriangle, ArrowLeftRight, ArrowRight, Bell, Brain, Calendar as CalendarIcon, CalendarCheck, CalendarDays, CalendarPlus, Car, Check, CheckCircle, ChevronRight, ClipboardList, Clock, Copy, Ellipsis, ExternalLink, FileDown, Grid3X3, HelpCircle, Lightbulb, ListChecks, Loader2, MapPin, Maximize2, Pen, PieChart, Plus, RefreshCw, Repeat, Search, Send, Settings, Sliders, Star, Sun, Trash2, Unplug, UserCog, Users, Video, Wand2, X } from 'lucide-react';
import { CalendarContextMenu } from './Calendar/CalendarContextMenu';
import { CalendarSidebar } from './Calendar/CalendarSidebar';
import { CalendarInlineModals } from './Calendar/CalendarInlineModals';
import { CalendarSettingsPanel } from './Calendar/CalendarSettingsPanel';
import { RSVPPanel } from './Calendar/RSVPPanel';
import { EventCommentThread } from './Calendar/EventCommentThread';
import { ViewMode, RecurrenceType, ReminderTime, EVENT_COLORS, EVENT_TYPES, Team, autoDetectEventType } from './Calendar/calendarTypes';
import {
  calendarAIService,
  MeetingEffectiveness,
} from '../services/calendarAIService';
import { useCalendarAI } from '../hooks/useCalendarAI';
import { useCalendarTeam } from '../hooks/useCalendarTeam';

// Team busy-time overlay (#134). The overlay was rendered from pseudo-random
// fabricated blocks under real contact names — there is no real teammate
// availability source yet. Gated OFF for v1 so no fabricated data is shown;
// flip to true once real teammate busy-times exist. Gating here also de-taints
// the free-time finder (which subtracts overlayEvents from real availability).
const TEAM_BUSY_OVERLAY_ENABLED = false;

interface CalendarProps {
  contacts: Contact[];
  openTaskPanel?: boolean;
  onNavigateToIntegrations?: () => void;
}

// ── Recurring-event expansion (#128) ─────────────────────────────────────────
// Map the simple UI recurrence choice to an RFC-5545 RRULE persisted on the
// parent row. COUNT values mirror the previous local-copy behavior (daily +30,
// others +12) so the visible series length is unchanged.
const RECURRENCE_RRULE: Record<Exclude<RecurrenceType, 'none'>, string> = {
  daily:   'FREQ=DAILY;COUNT=31',
  weekly:  'FREQ=WEEKLY;COUNT=13',
  monthly: 'FREQ=MONTHLY;COUNT=13',
  yearly:  'FREQ=YEARLY;COUNT=13',
};

// Generous display window for expansion. All UI-generated rules are COUNT-bounded,
// so the window only needs to be wide enough that COUNT (not the window edge) governs.
const RECUR_WINDOW_BACK_YEARS = 10;
const RECUR_WINDOW_FWD_YEARS = 20;

/**
 * Expand persisted recurring parents (rows carrying an RRULE) into virtual
 * instances for display. The real parent row keeps its UUID as occurrence #1 so
 * edit/delete on the original event still hits the right DB row; the remaining
 * occurrences are virtual (synthetic ids, regenerated on every load).
 */
const expandPersistedRecurring = (events: CalendarEvent[]): CalendarEvent[] => {
  const now = new Date();
  const winStart = new Date(now); winStart.setFullYear(now.getFullYear() - RECUR_WINDOW_BACK_YEARS);
  const winEnd = new Date(now); winEnd.setFullYear(now.getFullYear() + RECUR_WINDOW_FWD_YEARS);

  const out: CalendarEvent[] = [];
  for (const ev of events) {
    const isSeriesParent = !!ev.recurrence_rule && !ev.recurrence_parent_id && !ev.is_recurring_exception;
    if (!isSeriesParent) { out.push(ev); continue; }

    const instances = expandRecurringEvent(ev, winStart, winEnd);
    if (instances.length <= 1) { out.push(ev); continue; } // bad/empty rule → keep the real event

    // Occurrence #1 corresponds to the original event date: substitute the real
    // parent row (preserves UUID + editability); append the rest as virtual.
    let parentUsed = false;
    for (const inst of instances) {
      if (!parentUsed) { out.push(ev); parentUsed = true; }
      else out.push(inst);
    }
  }
  return out;
};


// ─── URL state (Cockpit PR 1) ────────────────────────────────────────────────
const CAL_URL_VIEWS: readonly ViewMode[] = ['today', 'month', 'week', 'day', 'year', 'agenda', 'timeline'];
const toLocalDateParam = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
type CalendarScene = 'schedule' | 'needs' | 'bookings' | 'team';
function readCalendarUrlState(): { view?: ViewMode; date?: Date; eventId?: string; scene?: CalendarScene } {
  if (typeof window === 'undefined') return {};
  try {
    const params = new URLSearchParams(window.location.search);
    const v = params.get('cal_view') as ViewMode | null;
    const d = params.get('cal_date');
    const m = d ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(d) : null;
    // Date-only strings parse as UTC; build a local date from the parts instead.
    const date = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
    return {
      view: v && CAL_URL_VIEWS.includes(v) ? v : undefined,
      date: date && !Number.isNaN(date.getTime()) ? date : undefined,
      eventId: params.get('cal_event') || undefined,
      scene: (['needs', 'bookings', 'team'] as const).find(s => s === params.get('cal_scene')),
    };
  } catch {
    return {};
  }
}
function writeCalendarUrlState(state: { view: ViewMode; date: Date; eventId?: string | null; scene?: CalendarScene } | null): void {
  try {
    const url = new URL(window.location.href);
    if (state) {
      url.searchParams.set('cal_view', state.view);
      url.searchParams.set('cal_date', toLocalDateParam(state.date));
      if (state.eventId) url.searchParams.set('cal_event', state.eventId);
      else url.searchParams.delete('cal_event');
      if (state.scene && state.scene !== 'schedule') url.searchParams.set('cal_scene', state.scene);
      else url.searchParams.delete('cal_scene');
    } else {
      url.searchParams.delete('cal_view');
      url.searchParams.delete('cal_date');
      url.searchParams.delete('cal_event');
      url.searchParams.delete('cal_scene');
    }
    const next = url.pathname + url.search + url.hash;
    if (next !== window.location.pathname + window.location.search + window.location.hash) {
      window.history.replaceState(window.history.state, '', next);
    }
  } catch { /* URL state is a convenience; never break the calendar over it */ }
}

const Calendar: React.FC<CalendarProps> = ({ contacts, openTaskPanel = false, onNavigateToIntegrations }) => {
  // Current user ID from Supabase auth
  const [currentUserId, setCurrentUserId] = useState<string>('');
  // Current user email — used for the real RSVP organizer check (#132).
  const [currentUserEmail, setCurrentUserEmail] = useState<string>('');
  // #104 Tier-1: post-meeting follow-up prompt is a hardcoded-template stub
  // (no AI) — hidden for v1 behind a flag.
  const postMeetingFollowupsEnabled = useFeatureFlag('postMeetingFollowups', currentUserId);

  // Mobile detection
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  /** Show swipe hint the first time user enters WeekView on mobile */
  const [showSwipeHint, setShowSwipeHint] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);

  // Cockpit PR 1: view, date and open event live in the URL
  // (?cal_view=week&cal_date=2026-12-14&cal_event=<id>) so they survive a
  // reload and can be linked. Read once here; written by the effect below.
  const initialUrlState = useRef(readCalendarUrlState());
  const [currentDate, setCurrentDate] = useState(() => initialUrlState.current.date ?? new Date());
  const [viewMode, setViewMode] = useState<ViewMode>(() => initialUrlState.current.view ?? (isMobile ? 'agenda' : 'today'));
  const viewModeRef = useRef(viewMode);
  // Cockpit PR 3: scene tabs (Schedule | Needs you), kept in ?cal_scene.
  const [scene, setScene] = useState<CalendarScene>(() => initialUrlState.current.scene ?? 'schedule');
  const needsKeyRef = useRef<((key: string) => boolean) | null>(null);
  const [bookingCounts, setBookingCounts] = useState({ pages: 0, newBookings: 0 });
  const persistRescheduleRef = useRef<((event: CalendarEvent, start: Date, end: Date) => void) | null>(null);
  const sceneRef = useRef(scene);
  useEffect(() => { sceneRef.current = scene; }, [scene]);
  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [visibleCalendars, setVisibleCalendars] = useState<Set<string>>(new Set(['user']));
  /** Per-calendar color overrides — persisted in localStorage as JSON */
  const [calendarColors, setCalendarColors] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem('cal_calendar_colors') || '{}'); } catch { return {}; }
  });
  const [colorPickerOpenFor, setColorPickerOpenFor] = useState<string | null>(null);
  const [showTaskPanel, setShowTaskPanel] = useState(openTaskPanel);
  const [showEventModal, setShowEventModal] = useState(false);
  // Calendar contributes its event-finder + view-switching commands to the
  // global palette via useRegisterCommands. The local Cmd+K state and modal
  // are gone — App.tsx owns Cmd+K, and the global palette renders at root.
  // The command surface is the global bar/pill (the centered modal was retired
  // in Phase 5). Dispatch the canonical open event; the pill listens for it.
  const openCommandPalette = () => window.dispatchEvent(new CustomEvent('pulse:command-palette-open'));
  const [showShortcutsHelp, setShowShortcutsHelp] = useState(false);
  const [showJumpToDate, setShowJumpToDate] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  /** Set of contact IDs whose busy-time overlay is visible on WeekView/DayView */
  const [overlayMemberIds, setOverlayMemberIds] = useState<Set<string>>(new Set());
  /** Whether the free-time finder panel is open */
  const [showFreeTimeFinder, setShowFreeTimeFinder] = useState(false);

  // Team management lives in useCalendarTeam (extracted Step 9).
  const {
    teams,
    selectedTeamId, setSelectedTeamId,
    showTeamModal, setShowTeamModal,
    editingTeam,
    newTeamName, setNewTeamName,
    newTeamColor, setNewTeamColor,
    newTeamMembers, setNewTeamMembers,
    handleCreateTeam,
    handleUpdateTeam,
    handleDeleteTeam,
    openEditTeam,
    resetTeamForm,
  } = useCalendarTeam();

  // Calendar Invite Modal State
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteContact, setInviteContact] = useState<Contact | null>(null);

  // Create New Google Calendar Modal
  const [showCreateCalendarModal, setShowCreateCalendarModal] = useState(false);
  const [newCalendarName, setNewCalendarName] = useState('');
  const [newCalendarDescription, setNewCalendarDescription] = useState('');
  const [creatingCalendar, setCreatingCalendar] = useState(false);

  // Calendar Settings Panel (in-page)
  const [showCalendarSettings, setShowCalendarSettings] = useState(false);

  // Resizable Sidebar
  const [sidebarWidth, setSidebarWidth] = useState(256);
  const [isResizing, setIsResizing] = useState(false);
  const minSidebarWidth = 200;
  const maxSidebarWidth = 400;

  // AI panel state + handlers live in useCalendarAI (extracted during the
  // impeccable critique Step 9 — see src/hooks/useCalendarAI.ts). The hook
  // owns: panel visibility, NL input, all "analyze X" handlers, goals
  // persistence, meeting-prep + reschedule modals. We destructure here so
  // the rest of Calendar.tsx (in particular the CalendarAIPanel mount JSX
  // ~line 3219) keeps the same variable names without prop-by-prop rewires.

  // Out-of-hook AI-adjacent state (separate concerns kept in Calendar.tsx):
  const [followUps, setFollowUps] = useState<PostMeetingFollowUp[]>([]);
  const [activeFollowUpPrompt, setActiveFollowUpPrompt] = useState<PostMeetingFollowUp | null>(null);
  const [meetingScores, setMeetingScores] = useState<Map<string, MeetingEffectiveness>>(new Map());
  const [voiceCommandResult, setVoiceCommandResult] = useState<{ action: string; response: string; data?: any } | null>(null);

  // New Event Form State
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventDate, setNewEventDate] = useState('');
  const [newEventTime, setNewEventTime] = useState('');
  const [newEventEndTime, setNewEventEndTime] = useState('');
  const [newEventDesc, setNewEventDesc] = useState('');
  const [newEventAttendees, setNewEventAttendees] = useState<string[]>([]);
  const [newEventColor, setNewEventColor] = useState(EVENT_COLORS[0].class);
  const [newEventType, setNewEventType] = useState<CalendarEvent['type']>('event');
  const [newEventRecurrence, setNewEventRecurrence] = useState<RecurrenceType>('none');
  const [newEventReminder, setNewEventReminder] = useState<ReminderTime>(
    () => (localStorage.getItem('cal_default_reminder') as ReminderTime | null) ?? '15min'
  );
  /** Persist the chosen reminder so it becomes the new default for all future events */
  const setAndPersistReminder = useCallback((val: ReminderTime) => {
    setNewEventReminder(val);
    localStorage.setItem('cal_default_reminder', val);
  }, []);
  const [newEventLocation, setNewEventLocation] = useState('');
  const [newEventAllDay, setNewEventAllDay] = useState(false);
  const [newEventStatus, setNewEventStatus] = useState<'confirmed' | 'tentative' | 'cancelled'>('confirmed');
  // Calendar Cockpit PR 5: '' = personal, otherwise a team_calendars.id.
  const [newEventTeamCalendarId, setNewEventTeamCalendarId] = useState<string>('');

  // ─── AI panel state + handlers (extracted to useCalendarAI) ──────────
  // Destructured into the same names the rest of this file uses so the
  // CalendarAIPanel mount JSX (~line 3175) and event-detail JSX keep
  // working without prop renames.
  const {
    showAIPanel, setShowAIPanel,
    aiPanelTab, setAIPanelTab,
    aiLoading, setAILoading,
    naturalLanguageInput, setNaturalLanguageInput,
    schedulingSuggestions,
    meetingPrep,
    conflicts,
    focusBlocks,
    travelBuffers,
    relationshipInsights,
    rescheduleOptions,
    goalAlignments,
    analytics,
    goals,
    showGoalModal,
    editingGoal,
    openGoalModal,
    closeGoalModal,
    saveGoal,
    deleteGoal,
    showMeetingPrepModal,
    prepEvent,
    closeMeetingPrep,
    showRescheduleModal,
    rescheduleEvent,
    closeRescheduleModal,
    handleNaturalLanguageSubmit,
    handleGetSuggestions,
    handleGenerateMeetingPrep,
    handleDetectConflicts,
    handleSuggestFocusBlocks,
    handleAddFocusBlock,
    handleAnalyzeTravelBuffers,
    handleAnalyzeRelationships,
    handleGenerateAnalytics,
    handleAnalyzeGoalAlignment,
    handleSmartReschedule,
    handleApplyReschedule,
  } = useCalendarAI({
    events,
    contacts,
    tasks,
    setEvents,
    setNewEventTitle,
    setNewEventDate,
    setNewEventTime,
    setNewEventEndTime,
    setNewEventType,
    setNewEventLocation,
    setNewEventDesc,
    setNewEventAllDay,
    setNewEventAttendees,
    setShowEventModal,
    // Cockpit PR 3: Smart Reschedule saves through handleEventReschedule
    // (defined further down, so reached through a ref).
    onPersistReschedule: (ev, start, end) => persistRescheduleRef.current?.(ev, start, end),
  });

  // (Drag-and-drop is owned by the view components — MonthView keeps its own
  //  draggedEventId / dragOverDate state in CalendarViews.tsx, Week/Day use the
  //  shared useDragReschedule hook there. Both paths route through the
  //  onEventReschedule prop → handleEventReschedule, which carries undo.)

  // Event Detail View
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [showEventDetail, setShowEventDetail] = useState(false);
  const [eventDetailTab, setEventDetailTab] = useState<'details' | 'attendees' | 'comments'>('details');

  // Day Detail Modal State
  const [showDayDetail, setShowDayDetail] = useState(false);
  const [dayDetailDate, setDayDetailDate] = useState<Date | null>(null);
  const [dayDetailEvents, setDayDetailEvents] = useState<CalendarEvent[]>([]);

  // Custom Event Types Manager
  const [showCustomTypesManager, setShowCustomTypesManager] = useState(false);
  const [customEventTypes, setCustomEventTypes] = useState(customEventTypesService.getAll());

  const refreshCustomTypes = useCallback(() => {
    setCustomEventTypes(customEventTypesService.getAll());
  }, []);

  // All event types: built-in + custom merged
  const allEventTypes = useMemo(() => [
    ...EVENT_TYPES,
    ...customEventTypes.map(ct => ({
      id: ct.id,
      name: ct.name,
      icon: ct.icon,
      color: ct.color,
    })),
  ], [customEventTypes]);

  // Settings Panel (showCalendarSettings used below)
  const [weekStartsOn, setWeekStartsOn] = useState<'sunday' | 'monday'>('sunday');
  const [showWeekNumbers, setShowWeekNumbers] = useState(false);

  // Search/Filter — debounced for performance
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterEventType, setFilterEventType] = useState<string>('all');

  // Upcoming Events Panel
  const [showUpcoming, setShowUpcoming] = useState(false);

  // Hero motion: directional grid slide on prev/next navigation. Today gets its own
  // arrival ripple (one-shot ring expansion on the today day-number) instead of a slide
  // — confirms "you arrived" without re-orienting the grid the user just chose to revisit.
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const [navAnim, setNavAnim] = useState<{ direction: 'forward' | 'backward'; tick: number } | null>(null);
  const [todayArrivalTick, setTodayArrivalTick] = useState(0);

  // Initial-fetch skeleton state — flips false once events array first populates or
  // the load resolves with zero events.
  const [eventsLoading, setEventsLoading] = useState(true);

  // +N more origin-aware reveal: capture click coordinates so DayDetailModal
  // scales in from the cell that triggered it.
  const [dayDetailOrigin, setDayDetailOrigin] = useState<{ x: number; y: number } | null>(null);

  // Context Menu State
  const [contextMenu, setContextMenu] = useState<{
    visible: boolean;
    x: number;
    y: number;
    type: 'day' | 'event';
    date?: Date;
    eventId?: string;
  }>({ visible: false, x: 0, y: 0, type: 'day' });

  // Edit Event State
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);

  // Google Calendar State
  const [googleCalendars, setGoogleCalendars] = useState<GoogleCalendar[]>([]);
  const [googleConnected, setGoogleConnected] = useState(false);
  const [syncingGoogle, setSyncingGoogle] = useState(false);
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  // True when Google returns a reauth/scope failure — the stored grant is stale
  // and only a `prompt: consent` reconnect can restore Calendar access. Drives
  // the persistent reconnect banner.
  const [googleNeedsReconnect, setGoogleNeedsReconnect] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [loadedMonths, setLoadedMonths] = useState<Set<string>>(new Set());
  const [historicalSyncComplete, setHistoricalSyncComplete] = useState(false);

  // Outlook Calendar State
  const [outlookConnected, setOutlookConnected] = useState(false);
  const [syncingOutlook, setSyncingOutlook] = useState(false);
  const [outlookError, setOutlookError] = useState<string | null>(null);
  const [outlookUserEmail, setOutlookUserEmail] = useState<string | null>(null);

  // Load local events and check Google Calendar connection
  useEffect(() => {
    const loadData = async () => {
      // Load local events
      try {
        const e = await fetchCalendarEvents();
        const t = await fetchTasks();
        // Keep teammates' shared-calendar events if they loaded first (PR 5).
        setEvents(prev => [...expandPersistedRecurring(e), ...prev.filter(x => x.readOnly)]);
        setTasks(t);
      } finally {
        // Skeleton goes away once the local fetch resolves, even if it returns
        // zero events. Remote sync below populates incrementally.
        setEventsLoading(false);
      }

      // Check Google Calendar connection
      try {
        const connected = await googleCalendarService.isConnected();
        setGoogleConnected(connected);
        if (connected) {
          // Fetch historical events on initial load (2 years back)
          await syncGoogleCalendar(true);
        }
      } catch (error) {
        console.log('Google Calendar not connected');
      }

      // Check Outlook connection
      const outlookConn = outlookCalendarService.isConnected();
      setOutlookConnected(outlookConn);
      if (outlookConn) {
        try {
          const profile = await outlookCalendarService.getUserProfile();
          if (profile?.mail) setOutlookUserEmail(profile.mail);
          await syncOutlookCalendar();
        } catch {
          console.log('Outlook Calendar check failed');
        }
      }
    };
    loadData();
  }, []);

  // Team calendars (PR 5): teammates' events on calendars I belong to load
  // read-only (RLS calendar_events_team_read, PR-104). My own events on a
  // team calendar already come through getCalendarEvents above.
  const [teamCalendars, setTeamCalendars] = useState<TeamCalendar[]>([]);
  const loadTeamCalendars = useCallback(async () => {
    try {
      const cals = await getMyTeamCalendars();
      setTeamCalendars(cals);
      const teamEvents = await dataService.getTeamCalendarEvents(cals.map(c => c.id));
      setEvents(prev => [...prev.filter(e => !e.readOnly), ...expandPersistedRecurring(teamEvents)]);
      setVisibleCalendars(prev => {
        const next = new Set(prev);
        cals.forEach(c => next.add(c.id));
        return next;
      });
    } catch (err) {
      console.error('Failed to load team calendars', err);
    }
  }, []);

  // Resolve current user ID from Supabase auth
  useEffect(() => {
    const resolve = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user?.id) setCurrentUserId(user.id);
        if (user?.email) setCurrentUserEmail(user.email);
      } catch { /* auth not available yet */ }
    };
    resolve();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setCurrentUserId(session?.user?.id ?? '');
      setCurrentUserEmail(session?.user?.email ?? '');
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (currentUserId) void loadTeamCalendars();
  }, [currentUserId, loadTeamCalendars]);

  // Live updates for teammates' events (calendar_events is in the realtime
  // publication since PR-115; RLS limits rows to calendars I belong to).
  // Any change by someone else refetches the team events, debounced.
  const teamCalendarKey = teamCalendars.map(c => c.id).sort().join(',');
  useEffect(() => {
    if (!currentUserId || !teamCalendarKey) return;
    let timer: number | undefined;
    const channel = supabase
      .channel(`calendar_team_events:${currentUserId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'calendar_events',
        filter: `team_calendar_id=in.(${teamCalendarKey})`,
      }, (payload) => {
        const row = (payload.new && Object.keys(payload.new).length ? payload.new : payload.old) as { user_id?: string } | undefined;
        if (row?.user_id === currentUserId) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => { void loadTeamCalendars(); }, 400);
      })
      .subscribe();
    return () => {
      window.clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [currentUserId, teamCalendarKey, loadTeamCalendars]);

  // Teams persistence lives in useCalendarTeam.

  // Persist goals to localStorage on change
  useEffect(() => {
    localStorage.setItem('cal_goals', JSON.stringify(goals));
  }, [goals]);

  // Debounce search input by 300ms
  useEffect(() => {
    if (!searchInput) { setSearchQuery(''); return; }
    const timer = setTimeout(() => setSearchQuery(searchInput), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Sync with Google Calendar
  const syncGoogleCalendar = useCallback(async (fetchHistorical = false) => {
    if (syncingGoogle) return;

    setSyncingGoogle(true);
    setSyncError(null);

    try {
      // Get calendar list
      const calendars = await googleCalendarService.getCalendarList();
      setGoogleCalendars(calendars);

      // Add Google calendars to visible set
      // Functional update so team-calendar ids added meanwhile are kept (PR 5).
      setVisibleCalendars(prev => {
        const newVisible = new Set(prev);
        calendars.forEach(cal => {
          if (cal.primary) newVisible.add(cal.id);
        });
        return newVisible;
      });

      let googleEvents: CalendarEvent[];

      if (fetchHistorical && !historicalSyncComplete) {
        // Fetch historical events (2 years back, 1 year ahead)
        googleEvents = await googleCalendarService.getHistoricalEvents({
          yearsBack: 2,
        });
        setHistoricalSyncComplete(true);
        // Mark all fetched months as loaded
        const newLoadedMonths = new Set(loadedMonths);
        googleEvents.forEach(ev => {
          const key = `${ev.start.getFullYear()}-${ev.start.getMonth()}`;
          newLoadedMonths.add(key);
        });
        setLoadedMonths(newLoadedMonths);
      } else {
        // Get events for the current month view only
        const startOfMonth = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
        const endOfMonth = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0);
        endOfMonth.setHours(23, 59, 59, 999);

        googleEvents = await googleCalendarService.getAllEvents({
          timeMin: startOfMonth,
          timeMax: endOfMonth,
        });

        // Mark this month as loaded
        const monthKey = `${currentDate.getFullYear()}-${currentDate.getMonth()}`;
        setLoadedMonths(prev => new Set([...prev, monthKey]));
      }

      // Auto-categorize Google events that have a generic type
      const categorizedGoogleEvents = googleEvents.map(e => {
        if (!e.type || e.type === 'event') {
          const detected = autoDetectEventType(e.title, e.description, e.location);
          return detected !== 'event' ? { ...e, type: detected as CalendarEvent['type'] } : e;
        }
        return e;
      });

      // Merge with local events (avoid duplicates by checking googleEventId)
      setEvents(prev => {
        const localEvents = prev.filter(e => !e.googleEventId);
        // Also filter out duplicate Google events
        const existingGoogleIds = new Set(prev.filter(e => e.googleEventId).map(e => e.googleEventId));
        const newGoogleEvents = categorizedGoogleEvents.filter(e => !existingGoogleIds.has(e.googleEventId));
        return [...localEvents, ...prev.filter(e => e.googleEventId), ...newGoogleEvents];
      });

      setLastSynced(new Date());
      setGoogleConnected(true);
      setGoogleNeedsReconnect(false);
    } catch (error: any) {
      console.error('Failed to sync Google Calendar:', error);

      // Check for specific error codes
      if (error.code === 'GOOGLE_CALENDAR_NOT_CONNECTED' || error.message === 'GOOGLE_CALENDAR_NOT_CONNECTED') {
        // This is expected when user hasn't connected Google Calendar yet
        setGoogleConnected(false);
        setSyncError(null); // Don't show error, just show connect button
      } else if (error.code === 'GOOGLE_CALENDAR_REAUTH_REQUIRED' || error.requiresReauth) {
        // Stale/insufficient grant — refreshing can't fix it; surface the
        // persistent reconnect banner instead. De-dupe the toast with a stable
        // id so parallel calendar/event calls don't stack identical toasts.
        setGoogleNeedsReconnect(true);
        setSyncError(null);
        toast.error('Google Calendar disconnected — reconnect to restore access.', {
          id: 'google-cal-reauth',
        });
      } else {
        const msg = error.userMessage || error.message || 'Failed to sync';
        setSyncError(msg);
        // Surface as a toast too, not only sidebar text (#130).
        toast.error(`Google Calendar sync failed: ${msg}`, { id: 'google-cal-sync-error' });
        if (error.message?.includes('re-authenticate') || error.message?.includes('401')) {
          setGoogleConnected(false);
        }
      }
    } finally {
      setSyncingGoogle(false);
    }
  }, [syncingGoogle, currentDate, visibleCalendars, historicalSyncComplete, loadedMonths]);

  // Reconnect Google in-place. reauthorizeGoogle() forces the consent screen
  // (signInWithOAuth + `prompt: 'consent'` + full GOOGLE_SCOPES) — the proven
  // pattern that re-grants Calendar scope on a stale grant WITHOUT a manual
  // revoke (a plain re-login with `select_account` silently reuses the old,
  // scope-short grant). It redirects out to Google and back to the current view.
  const reconnectGoogle = useCallback(async () => {
    if (reconnecting) return;
    setReconnecting(true);
    try {
      const ok = await reauthorizeGoogle(window.location.pathname + window.location.search);
      if (!ok) {
        toast.error('Could not start Google reconnect. Try Settings → Integrations.', {
          id: 'google-cal-reauth',
        });
        setReconnecting(false);
      }
      // On success the browser redirects to Google; no further work here.
    } catch (err) {
      console.error('[Calendar] Google reconnect failed to start:', err);
      toast.error('Could not start Google reconnect. Try Settings → Integrations.', {
        id: 'google-cal-reauth',
      });
      setReconnecting(false);
    }
  }, [reconnecting]);

  // Sync with Outlook Calendar
  const syncOutlookCalendar = useCallback(async () => {
    if (syncingOutlook) return;
    setSyncingOutlook(true);
    setOutlookError(null);
    try {
      const now   = new Date();
      const start = new Date(now.getFullYear() - 1, 0, 1);
      const end   = new Date(now.getFullYear() + 1, 11, 31);
      const outlookEvents = await outlookCalendarService.getAllCalendarsEvents(start, end);

      setEvents(prev => {
        // Remove stale Outlook events, keep Google + local
        const nonOutlook = prev.filter(e => e.source !== 'outlook');
        // Deduplicate by outlookEventId
        const existingIds = new Set(prev.filter(e => e.source === 'outlook').map(e => e.outlookEventId));
        const newEvents   = outlookEvents.filter(e => !existingIds.has(e.outlookEventId));
        return [...nonOutlook, ...newEvents];
      });

      setOutlookConnected(true);
    } catch (err: any) {
      console.error('[Outlook] Sync failed:', err);
      const msg = err.message || 'Failed to sync Outlook Calendar';
      setOutlookError(msg);
      // Surface as a toast too, not only sidebar text (#130).
      toast.error(`Outlook sync failed: ${msg}`);
      if (err.message?.includes('expired') || err.message?.includes('reconnect')) {
        setOutlookConnected(false);
      }
    } finally {
      setSyncingOutlook(false);
    }
  }, [syncingOutlook]);

  // Disconnect Outlook
  const disconnectOutlook = useCallback(() => {
    outlookCalendarService.disconnect();
    setOutlookConnected(false);
    setOutlookUserEmail(null);
    setEvents(prev => prev.filter(e => e.source !== 'outlook'));
  }, []);

  // Connect Outlook (triggers OAuth redirect)
  const connectOutlook = useCallback(async () => {
    try {
      await outlookCalendarService.connect();
    } catch (err: any) {
      setOutlookError(err.message || 'Could not start Outlook sign-in');
    }
  }, []);

  // Lazy load events when navigating to past/future months
  const loadMonthEvents = useCallback(async (year: number, month: number) => {
    const monthKey = `${year}-${month}`;
    if (loadedMonths.has(monthKey) || !googleConnected || syncingGoogle) return;

    try {
      const monthEvents = await googleCalendarService.getEventsByMonth(year, month);
      setLoadedMonths(prev => new Set([...prev, monthKey]));
      setEvents(prev => {
        const existingGoogleIds = new Set(prev.filter(e => e.googleEventId).map(e => e.googleEventId));
        const newEvents = monthEvents.filter(e => !existingGoogleIds.has(e.googleEventId));
        return [...prev, ...newEvents];
      });
    } catch (error: any) {
      console.error(`Failed to load events for ${year}-${month}:`, error);
      if (error?.code === 'GOOGLE_CALENDAR_REAUTH_REQUIRED' || error?.requiresReauth) {
        setGoogleNeedsReconnect(true);
        toast.error('Google Calendar disconnected — reconnect to restore access.', {
          id: 'google-cal-reauth',
        });
      }
    }
  }, [loadedMonths, googleConnected, syncingGoogle]);

  // Lazy load events when navigating to different months
  useEffect(() => {
    if (googleConnected && !historicalSyncComplete) {
      // If not synced historically, load current month
      loadMonthEvents(currentDate.getFullYear(), currentDate.getMonth());
    }
  }, [currentDate.getMonth(), currentDate.getFullYear(), googleConnected, historicalSyncComplete, loadMonthEvents]);

  // Handle openTaskPanel prop
  useEffect(() => {
    if (openTaskPanel) {
      setShowTaskPanel(true);
    }
  }, [openTaskPanel]);

  // Mobile detection
  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 768;
      setIsMobile(mobile);
      // Switch to appropriate view when screen size changes
      if (mobile && (viewModeRef.current === 'week' || viewModeRef.current === 'month' || viewModeRef.current === 'today')) {
        setViewMode('agenda');
      } else if (!mobile && viewModeRef.current === 'agenda') {
        setViewMode('today');
      }
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []); // listener registered once, reads latest viewMode via ref

  // Post-meeting follow-up monitoring
  useEffect(() => {
    if (!postMeetingFollowupsEnabled) return; // #104 Tier-1: stub hidden for v1
    // Start monitoring for ended meetings
    postMeetingService.startMonitoring(events);

    // Listen for meeting ended events
    const handleMeetingEnded = (event: Event) => {
      const customEvent = event as CustomEvent<PostMeetingFollowUp>;
      setActiveFollowUpPrompt(customEvent.detail);
      setFollowUps(postMeetingService.getPendingFollowUps());
    };

    // Listen for follow-up updates
    const handleFollowUpUpdated = () => {
      setFollowUps(postMeetingService.getPendingFollowUps());
    };

    window.addEventListener('pulse:meeting-ended', handleMeetingEnded as EventListener);
    window.addEventListener('pulse:followup-updated', handleFollowUpUpdated);

    return () => {
      postMeetingService.stopMonitoring();
      window.removeEventListener('pulse:meeting-ended', handleMeetingEnded as EventListener);
      window.removeEventListener('pulse:followup-updated', handleFollowUpUpdated);
    };
  }, [events, postMeetingFollowupsEnabled]);

  // Navigation handlers — defined here so keyboard shortcut useEffect can reference them
  const handlePrev = useCallback(() => {
    setNavAnim({ direction: 'backward', tick: Date.now() });
    const newDate = new Date(currentDate);
    if (viewMode === 'year') newDate.setFullYear(newDate.getFullYear() - 1);
    else if (viewMode === 'month' || viewMode === 'agenda') newDate.setMonth(newDate.getMonth() - 1);
    // Week shows 7 days; the timeline view shows 14 (CalendarTimelineView DAY_COUNT).
    else if (viewMode === 'week') newDate.setDate(newDate.getDate() - 7);
    else if (viewMode === 'timeline') newDate.setDate(newDate.getDate() - 14);
    else newDate.setDate(newDate.getDate() - 1);
    setCurrentDate(newDate);
  }, [currentDate, viewMode]);

  const handleNext = useCallback(() => {
    setNavAnim({ direction: 'forward', tick: Date.now() });
    const newDate = new Date(currentDate);
    if (viewMode === 'year') newDate.setFullYear(newDate.getFullYear() + 1);
    else if (viewMode === 'month' || viewMode === 'agenda') newDate.setMonth(newDate.getMonth() + 1);
    else if (viewMode === 'week') newDate.setDate(newDate.getDate() + 7);
    else if (viewMode === 'timeline') newDate.setDate(newDate.getDate() + 14);
    else newDate.setDate(newDate.getDate() + 1);
    setCurrentDate(newDate);
  }, [currentDate, viewMode]);

  // Apply directional slide class to the grid wrapper. Force reflow so consecutive
  // clicks restart the animation cleanly.
  useEffect(() => {
    if (!navAnim) return;
    const el = gridContainerRef.current;
    if (!el) return;
    el.classList.remove('cal-grid-nav-forward', 'cal-grid-nav-backward');
    // Trigger reflow — dot-access on offsetWidth is enough.
    void el.offsetWidth;
    el.classList.add(`cal-grid-nav-${navAnim.direction}`);
  }, [navAnim]);

  // Today arrival ripple — adds .cal-today-arrival to the grid wrapper for 700ms.
  // CSS attaches a one-shot ring expansion to .cal-day-cell.today .cal-day-number::after.
  // No-op when reduced-motion is set (the descendant ::after animation is gated globally).
  const handleToday = useCallback(() => {
    setCurrentDate(new Date());
    setTodayArrivalTick(Date.now());
  }, []);

  useEffect(() => {
    if (!todayArrivalTick) return;
    const el = gridContainerRef.current;
    if (!el) return;
    el.classList.remove('cal-today-arrival');
    void el.offsetWidth;
    el.classList.add('cal-today-arrival');
    const t = window.setTimeout(() => {
      el.classList.remove('cal-today-arrival');
    }, 750);
    return () => window.clearTimeout(t);
  }, [todayArrivalTick]);

  // Undo toast — Pulse Signal Strip with a single Undo affordance.
  // Renders via the app-wide <PulseToaster /> mounted in main.tsx.
  // Returns the toast id so callers can dismiss it programmatically when a
  // newer op supersedes an older one (see pendingOpsRef).
  const showUndoToast = useCallback((label: string, onUndo: () => void): string => {
    return pulseToast({ kind: 'neutral', message: label, duration: 6000, undo: { onUndo } });
  }, []);

  // Pending-op tracker: keyed by event id. A new op for the same id supersedes
  // the prior op — its commit runs immediately, its toast is dismissed, its
  // timer is cleared. On unmount we eagerly fire every pending commit so the
  // user's expected persistence still happens even if they navigate away.
  type PendingOp = {
    toastId: string;
    timer: number;
    commit: () => void;
    rollback: () => void;
  };
  const pendingOpsRef = useRef<Map<string, PendingOp>>(new Map());

  const supersedePendingOp = useCallback((eventId: string) => {
    const prior = pendingOpsRef.current.get(eventId);
    if (!prior) return;
    window.clearTimeout(prior.timer);
    toast.dismiss(prior.toastId);
    try { prior.commit(); } catch (err) { console.error('Pending op commit failed:', err); }
    pendingOpsRef.current.delete(eventId);
  }, []);

  // Fire every pending commit on unmount so deferred persistence is not lost
  // when the user navigates away from Calendar before a 6s timer fires.
  useEffect(() => {
    const ops = pendingOpsRef.current;
    return () => {
      ops.forEach(op => {
        window.clearTimeout(op.timer);
        toast.dismiss(op.toastId);
        try { op.commit(); } catch (err) { console.error('Pending op commit failed on unmount:', err); }
      });
      ops.clear();
    };
  }, []);

  // Soft-delete with 6s undo window. Handles Supabase + Google + Outlook
  // deletion in the deferred commit so all three deletion paths (keyboard,
  // context menu, modal-detail Delete button) share identical recovery
  // semantics.
  const softDeleteEvent = useCallback((event: CalendarEvent) => {
    if (event.readOnly) {
      toast.error('This is a teammate\'s event; only its creator can change it');
      return;
    }
    supersedePendingOp(event.id);
    setEvents(prev => prev.filter(e => e.id !== event.id));

    const commit = () => {
      if (event.googleEventId && googleConnected) {
        googleCalendarService.deleteEvent(
          event.googleEventId,
          event.calendarId || 'primary',
          'all'
        ).catch(err => console.error('Failed to delete from Google Calendar:', err));
      }
      if (event.outlookEventId && outlookConnected) {
        outlookCalendarService.deleteEvent(
          event.outlookEventId,
          event.calendarId || 'primary'
        ).catch(err => console.error('Failed to delete from Outlook Calendar:', err));
      }
      // deleteEvent returns false on failure (errors swallowed), so branch on the
      // result — the row was already removed optimistically, so a silent failure
      // means it silently reappears on reload (#130).
      dataService.deleteEvent(event.id).then(ok => {
        if (!ok) toast.error("Couldn't delete event — it may reappear on refresh.");
      }).catch(err => {
        console.error('Failed to delete event from DB:', err);
        toast.error("Couldn't delete event — it may reappear on refresh.");
      });
    };

    const rollback = () => setEvents(prev => [...prev, event]);

    const timer = window.setTimeout(() => {
      if (pendingOpsRef.current.get(event.id)?.timer === timer) {
        pendingOpsRef.current.delete(event.id);
        commit();
      }
    }, 6000);

    const toastId = showUndoToast(`Deleted "${event.title}"`, () => {
      const op = pendingOpsRef.current.get(event.id);
      if (op?.timer === timer) {
        window.clearTimeout(op.timer);
        pendingOpsRef.current.delete(event.id);
        rollback();
      }
    });

    pendingOpsRef.current.set(event.id, { toastId, timer, commit, rollback });
  }, [showUndoToast, supersedePendingOp, googleConnected, outlookConnected]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;

      // Cmd+K — handled globally in App.tsx (opens the global palette).
      // Calendar registers its commands via useRegisterCommands above.

      // Cmd+J — jump to date (works even while typing)
      if (meta && e.key === 'j') {
        e.preventDefault();
        setShowJumpToDate(prev => !prev);
        return;
      }

      // Cmd+F — focus mode toggle (works even while typing)
      if (meta && e.key === 'f') {
        e.preventDefault();
        setFocusMode(prev => !prev);
        return;
      }

      // Don't fire remaining shortcuts when typing in an input/textarea
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (isOverlayOpen()) return;
      if (showEventModal || showDayDetail) return;

      // Cockpit PR 3: in Needs you, J/K/E/S/Enter belong to the queue, view
      // keys go back to the schedule, and Delete never removes an event.
      if (sceneRef.current !== 'schedule' && !meta) {
        if (sceneRef.current === 'needs' && !showEventDetail && needsKeyRef.current?.(e.key)) { e.preventDefault(); return; }
        if (e.key === 'Delete' || e.key === 'Backspace' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') return;
        if ('hdwmyalHDWMYAL'.includes(e.key) && e.key.length === 1) setScene('schedule');
      }

      switch (e.key) {
        // View switching
        case 'h': case 'H': setViewMode('today'); break;
        case 'd': case 'D': setViewMode('today'); break; // Cockpit: Day = hybrid day view
        case 'w': case 'W': setViewMode('week'); break;
        case 'm': case 'M': setViewMode('month'); break;
        case 'y': case 'Y': setViewMode('year'); break;
        case 'a': case 'A': setViewMode('agenda'); break;
        case 'l': case 'L': setViewMode('timeline'); break;
        // Navigation
        case 't': case 'T': handleToday(); break;
        case 'ArrowLeft':  if (!meta) { e.preventDefault(); handlePrev(); } break;
        case 'ArrowRight': if (!meta) { e.preventDefault(); handleNext(); } break;
        // New event
        case 'n': case 'c': case 'N': case 'C':
          setShowEventModal(true);
          break;
        // Edit selected event
        case 'e': case 'E':
          if (selectedEvent) openEventDetail(selectedEvent);
          break;
        // Delete selected event — soft-delete with 6s undo
        case 'Delete': case 'Backspace':
          if (selectedEvent?.readOnly) {
            softDeleteEvent(selectedEvent); // shows the see-only notice
          } else if (selectedEvent) {
            softDeleteEvent(selectedEvent);
            setSelectedEvent(null);
            setShowEventDetail(false);
          }
          break;
        // Search focus
        case '/':
          e.preventDefault();
          document.querySelector<HTMLInputElement>('input[placeholder="Search events..."]')?.focus();
          break;
        // AI panel
        case 'i': case 'I':
          if (meta) { e.preventDefault(); setShowAIPanel(prev => !prev); }
          break;
        // Shortcuts help sheet
        case '?':
          e.preventDefault();
          setShowShortcutsHelp(prev => !prev);
          break;
        // Escape — dismiss in priority order
        case 'Escape':
          if (showShortcutsHelp) { setShowShortcutsHelp(false); break; }
          if (showJumpToDate)    { setShowJumpToDate(false);    break; }
          if (focusMode)         { setFocusMode(false);         break; }
          if (showEventDetail)   { setShowEventDetail(false);   break; }
          setShowAIPanel(false);
          setShowCalendarSettings(false);
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showEventModal, showDayDetail, showShortcutsHelp, showJumpToDate, focusMode, showEventDetail, selectedEvent, handlePrev, handleNext, handleToday, softDeleteEvent]);

  // Swipe gesture navigation
  const navigateNext = useCallback(() => {
    const newDate = new Date(currentDate);
    if (viewMode === 'year') {
      newDate.setFullYear(newDate.getFullYear() + 1);
    } else if (viewMode === 'month' || viewMode === 'agenda') {
      newDate.setMonth(newDate.getMonth() + 1);
    } else if (viewMode === 'week') {
      newDate.setDate(newDate.getDate() + 7);
    } else if (viewMode === 'day') {
      newDate.setDate(newDate.getDate() + 1);
    }
    setCurrentDate(newDate);
  }, [currentDate, viewMode]);

  const navigatePrev = useCallback(() => {
    const newDate = new Date(currentDate);
    if (viewMode === 'year') {
      newDate.setFullYear(newDate.getFullYear() - 1);
    } else if (viewMode === 'month' || viewMode === 'agenda') {
      newDate.setMonth(newDate.getMonth() - 1);
    } else if (viewMode === 'week') {
      newDate.setDate(newDate.getDate() - 7);
    } else if (viewMode === 'day') {
      newDate.setDate(newDate.getDate() - 1);
    }
    setCurrentDate(newDate);
  }, [currentDate, viewMode]);

  const { handleTouchStart, handleTouchMove, handleTouchEnd: rawTouchEnd } = useSwipeGesture({
    onSwipeLeft: navigateNext,
    onSwipeRight: navigatePrev,
    minSwipeDistance: 75,
  });
  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    rawTouchEnd(e);
    if (showSwipeHint) {
      setShowSwipeHint(false);
      localStorage.setItem('cal_swipe_hint_seen', '1');
    }
  }, [rawTouchEnd, showSwipeHint]);

  // Pull-to-refresh for mobile
  const handleRefresh = useCallback(async () => {
    await syncGoogleCalendar();
  }, [syncGoogleCalendar]);

  const pullToRefresh = usePullToRefresh({
    onRefresh: handleRefresh,
    enabled: isMobile && googleConnected,
    threshold: 80,
  });

  // ─── Background sync polling — every 5 minutes ───────────────────────────
  // Show a one-time swipe hint when user first opens WeekView on mobile
  useEffect(() => {
    if (!isMobile || viewMode !== 'week') return;
    if (localStorage.getItem('cal_swipe_hint_seen')) return;
    setShowSwipeHint(true);
    const timer = setTimeout(() => {
      setShowSwipeHint(false);
      localStorage.setItem('cal_swipe_hint_seen', '1');
    }, 3000);
    return () => clearTimeout(timer);
  }, [isMobile, viewMode]);

  const SYNC_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

  useEffect(() => {
    // Don't poll if neither provider is connected
    if (!googleConnected && !outlookConnected) return;

    const poll = async () => {
      // Silent sync — don't set the loading spinners (those are for manual clicks)
      try {
        if (googleConnected && !syncingGoogle) {
          await syncGoogleCalendar();
        }
      } catch { /* swallow — errors already logged inside syncGoogleCalendar */ }

      try {
        if (outlookConnected && !syncingOutlook) {
          await syncOutlookCalendar();
        }
      } catch { /* swallow */ }
    };

    const timer = setInterval(poll, SYNC_INTERVAL_MS);
    return () => clearInterval(timer);
    // Re-register whenever connection state changes so we start/stop immediately
  }, [googleConnected, outlookConnected, syncGoogleCalendar, syncOutlookCalendar]);

  // ─── Conflict detection ───────────────────────────────────────────────────
  const [syncConflicts, setSyncConflicts] = useState<EventConflict[]>([]);
  // A set of conflict IDs dismissed by the user this session
  const [dismissedConflicts, setDismissedConflicts] = useState<Set<string>>(new Set());

  useEffect(() => {
    // Only run when multiple providers are active
    if (!googleConnected && !outlookConnected) { setSyncConflicts([]); return; }
    const detected = detectConflicts(events).filter(c => !dismissedConflicts.has(c.id));
    setSyncConflicts(detected);
  }, [events, googleConnected, outlookConnected, dismissedConflicts]);

  const handleConflictKeepA = useCallback((conflict: EventConflict) => {
    // Remove eventB from state + DB
    setEvents(prev => prev.filter(ev => ev.id !== conflict.eventB.id));
    dataService.deleteEvent(conflict.eventB.id).catch(() => {});
    setDismissedConflicts(prev => new Set([...prev, conflict.id]));
  }, []);

  const handleConflictKeepB = useCallback((conflict: EventConflict) => {
    // Remove eventA from state + DB
    setEvents(prev => prev.filter(ev => ev.id !== conflict.eventA.id));
    dataService.deleteEvent(conflict.eventA.id).catch(() => {});
    setDismissedConflicts(prev => new Set([...prev, conflict.id]));
  }, []);

  const handleConflictDismiss = useCallback((conflict: EventConflict) => {
    setDismissedConflicts(prev => new Set([...prev, conflict.id]));
  }, []);

  // Sidebar resize handlers
  const sidebarRef = useRef<HTMLDivElement>(null);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing || !sidebarRef.current) return;

      // Get the sidebar's parent container's left position
      const parentRect = sidebarRef.current.parentElement?.getBoundingClientRect();
      if (!parentRect) return;

      // Calculate width relative to the parent container's left edge
      const newWidth = e.clientX - parentRect.left;

      if (newWidth >= minSidebarWidth && newWidth <= maxSidebarWidth) {
        setSidebarWidth(newWidth);
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    if (isResizing) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
    }

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing]);

  // Get team members for selected team
  const selectedTeam = useMemo(() =>
    teams.find(t => t.id === selectedTeamId) || teams[0],
    [teams, selectedTeamId]
  );

  const teamMembers = useMemo(() => {
    // Filter contacts that are in the selected team OR have isTeamMember flag
    if (selectedTeam.memberIds.length > 0) {
      return contacts.filter(c => selectedTeam.memberIds.includes(c.id));
    }
    // Default: show contacts marked as team members
    return contacts.filter(c => c.isTeamMember || c.contactType === 'team');
  }, [contacts, selectedTeam]);

  /**
   * Convert a Tailwind avatar color class (e.g. "bg-blue-500") to a hex color
   * usable for inline CSS. Falls back to #6b7280 (zinc-500) if unrecognised.
   */
  const avatarColorToHex = useCallback((cls: string): string => {
    const map: Record<string, string> = {
      'bg-red-500': '#ef4444',    'bg-red-400': '#f87171',
      'bg-orange-500': '#f97316', 'bg-amber-500': '#f59e0b',
      'bg-yellow-500': '#eab308', 'bg-lime-500': '#84cc16',
      'bg-green-500': '#22c55e',  'bg-emerald-500': '#10b981',
      'bg-teal-500': '#14b8a6',   'bg-cyan-500': '#06b6d4',
      'bg-sky-500': '#0ea5e9',    'bg-blue-500': '#3b82f6',
      'bg-indigo-500': '#6366f1', 'bg-violet-500': '#8b5cf6',
      'bg-purple-500': '#a855f7', 'bg-fuchsia-500': '#d946ef',
      'bg-pink-500': '#ec4899',   'bg-rose-500': '#f43f5e',
      'bg-blue-400': '#60a5fa',   'bg-green-400': '#4ade80',
      'bg-purple-400': '#c084fc', 'bg-pink-400': '#f472b6',
    };
    return map[cls] ?? '#6b7280';
  }, []);

  /**
   * Generate simulated busy-time overlay events for the currently visible
   * team members. We derive "busy blocks" from the week window centred on
   * currentDate by spreading each member's working hours across the visible
   * days with a deterministic but varied pattern (so different members look
   * different without real calendar data).
   */
  const overlayEvents = useMemo<OverlayEvent[]>(() => {
    if (!TEAM_BUSY_OVERLAY_ENABLED) return []; // #134: no fabricated busy-times in v1
    if (overlayMemberIds.size === 0) return [];
    if (viewMode !== 'week' && viewMode !== 'day') return [];

    // Build a 7-day window centred on the current week (or just current day)
    const windowStart = new Date(currentDate);
    if (viewMode === 'week') {
      windowStart.setDate(windowStart.getDate() - windowStart.getDay());
    }
    const days = viewMode === 'week' ? 7 : 1;

    const result: OverlayEvent[] = [];

    teamMembers
      .filter(m => overlayMemberIds.has(m.id))
      .forEach((member, memberIdx) => {
        const color = avatarColorToHex(member.avatarColor);

        for (let d = 0; d < days; d++) {
          const day = new Date(windowStart);
          day.setDate(day.getDate() + d);

          // Skip weekends for realistic feel
          const dow = day.getDay();
          if (dow === 0 || dow === 6) continue;

          // Deterministic pseudo-random: hash memberIdx + day index
          const seed = (memberIdx + 1) * 31 + d;

          // Morning block: 9–11 or 10–12 depending on seed
          const morningStart = 9 + (seed % 2);
          const morningEnd   = morningStart + 1 + (seed % 3 === 0 ? 0.5 : 1);
          const blockStart1 = new Date(day);
          blockStart1.setHours(morningStart, 0, 0, 0);
          const blockEnd1 = new Date(day);
          blockEnd1.setHours(0, morningEnd * 60, 0, 0);
          blockEnd1.setTime(blockStart1.getTime() + (morningEnd - morningStart) * 60 * 60 * 1000);

          result.push({
            id: `overlay-${member.id}-${d}-am`,
            memberId: member.id,
            memberName: member.name,
            color,
            start: blockStart1,
            end: blockEnd1,
          });

          // Afternoon block if seed allows (avoids monotony)
          if (seed % 3 !== 2) {
            const afStart = 14 + (seed % 2);
            const afDuration = 1 + (seed % 2 === 0 ? 0.5 : 1);
            const blockStart2 = new Date(day);
            blockStart2.setHours(afStart, 0, 0, 0);
            const blockEnd2 = new Date(blockStart2.getTime() + afDuration * 60 * 60 * 1000);

            result.push({
              id: `overlay-${member.id}-${d}-pm`,
              memberId: member.id,
              memberName: member.name,
              color,
              start: blockStart2,
              end: blockEnd2,
            });
          }
        }
      });

    return result;
  }, [overlayMemberIds, teamMembers, currentDate, viewMode, avatarColorToHex]);

  // Team CRUD handlers moved to useCalendarTeam.

  // Calendar invite function
  const handleSendInvite = async (contact: Contact, eventDetails: {
    title: string;
    date: string;
    startTime: string;
    endTime: string;
    description?: string;
  }) => {
    const start = new Date(`${eventDetails.date}T${eventDetails.startTime}`);
    const end = new Date(`${eventDetails.date}T${eventDetails.endTime}`);

    const newEvent: CalendarEvent = {
      id: crypto.randomUUID(),
      title: eventDetails.title,
      start,
      end,
      color: 'bg-blue-600',
      calendarId: 'user',
      allDay: false,
      description: eventDetails.description,
      attendees: [contact.email],
      type: 'meet',
    };

    // Create in Google Calendar if connected (will send invite)
    if (googleConnected) {
      try {
        const googleEvent = await googleCalendarService.createEvent(newEvent, 'primary', {
          sendUpdates: 'all' // This sends email invites to attendees
        });
        newEvent.id = googleEvent.id;
        newEvent.googleEventId = googleEvent.googleEventId;
        newEvent.calendarId = googleEvent.calendarId;
      } catch (error) {
        console.error('Failed to create Google Calendar event:', error);
      }
    }

    setEvents(prev => [...prev, newEvent]);
    setShowInviteModal(false);
    setInviteContact(null);
  };

  // Create new Google Calendar
  const handleCreateGoogleCalendar = async () => {
    if (!newCalendarName.trim() || !googleConnected) return;

    setCreatingCalendar(true);
    try {
      // Use Google Calendar API to create a new calendar
      const response = await googleCalendarService.createCalendar({
        summary: newCalendarName.trim(),
        description: newCalendarDescription,
      });

      // Refresh calendars list
      await syncGoogleCalendar();

      setShowCreateCalendarModal(false);
      setNewCalendarName('');
      setNewCalendarDescription('');
    } catch (error) {
      console.error('Failed to create Google Calendar:', error);
    } finally {
      setCreatingCalendar(false);
    }
  };

  // AI feature handlers moved to useCalendarAI (above). Voice command +
  // post-meeting follow-up handlers stay below (different concern).

  // Process voice command
  const handleVoiceCommand = async (command: string) => {
    setAILoading(true);
    try {
      const result = await calendarAIService.processVoiceCommand(command, contacts, events);
      setVoiceCommandResult(result);

      // Handle actions
      if (result.action === 'create_event' && result.data) {
        const parsed = result.data;
        setNewEventTitle(parsed.title || '');
        if (parsed.start) {
          setNewEventDate(parsed.start.toISOString().split('T')[0]);
          setNewEventTime(parsed.start.toTimeString().slice(0, 5));
        }
        if (parsed.end) {
          setNewEventEndTime(parsed.end.toTimeString().slice(0, 5));
        }
        setShowEventModal(true);
      }
    } catch (error) {
      console.error('Failed to process voice command:', error);
    } finally {
      setAILoading(false);
    }
  };

  // Generate meeting follow-up
  const handleGenerateFollowUp = async (event: CalendarEvent, notes?: string) => {
    setAILoading(true);
    try {
      const followUp = await calendarAIService.generateMeetingFollowUp(event, notes);
      setFollowUps(prev => [...prev, followUp as unknown as PostMeetingFollowUp]);
    } catch (error) {
      console.error('Failed to generate follow-up:', error);
    } finally {
      setAILoading(false);
    }
  };

  // Run all AI analyses
  const handleRunAllAnalyses = async () => {
    setAILoading(true);
    try {
      await Promise.all([
        handleDetectConflicts(),
        handleAnalyzeTravelBuffers(),
        handleAnalyzeRelationships(),
        handleGenerateAnalytics(),
        handleAnalyzeGoalAlignment(),
        handleSuggestFocusBlocks(),
      ]);
    } catch (error) {
      console.error('Failed to run analyses:', error);
    } finally {
      setAILoading(false);
    }
  };

  const getDaysInMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const getFirstDayOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1).getDay();
  
  const getWeekDays = (date: Date) => {
    const start = new Date(date);
    start.setDate(start.getDate() - start.getDay());
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      days.push(d);
    }
    return days;
  };

  const toggleCalendarVisibility = (id: string) => {
    const newSet = new Set(visibleCalendars);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setVisibleCalendars(newSet);
  };

  const setCalendarColor = useCallback((calId: string, color: string) => {
    setCalendarColors(prev => {
      const next = { ...prev, [calId]: color };
      localStorage.setItem('cal_calendar_colors', JSON.stringify(next));
      return next;
    });
    setColorPickerOpenFor(null);
  }, []);

  // Close color picker popover when clicking elsewhere
  useEffect(() => {
    if (!colorPickerOpenFor) return;
    const close = () => setColorPickerOpenFor(null);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [colorPickerOpenFor]);

  // Close export menu when clicking elsewhere
  useEffect(() => {
    if (!showExportMenu) return;
    const close = () => setShowExportMenu(false);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [showExportMenu]);

  const toggleTask = (taskId: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;
    const nextCompleted = !task.completed;
    // Optimistic flip, then persist so it survives reload (#134). On failure,
    // revert and surface a toast (same pattern as the event write paths).
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, completed: nextCompleted } : t));
    const revert = () => setTasks(prev => prev.map(t => t.id === taskId ? { ...t, completed: !nextCompleted } : t));
    dataService.updateTask(taskId, { completed: nextCompleted }).then(saved => {
      if (!saved) { toast.error("Couldn't update task — check your connection and try again."); revert(); }
    }).catch(err => {
      console.error('Failed to persist task toggle:', err);
      toast.error("Couldn't update task — check your connection and try again.");
      revert();
    });
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEventTitle || !newEventDate) return;

    const start = new Date(`${newEventDate}T${newEventTime || '09:00'}`);
    const end = newEventEndTime
      ? new Date(`${newEventDate}T${newEventEndTime}`)
      : new Date(start.getTime() + 60 * 60 * 1000);

    if (editingEvent) {
      // Update existing event
      const updatedEvent = {
        ...editingEvent,
        title: newEventTitle,
        start,
        end,
        description: newEventDesc,
        // All day only when the toggle says so. The old `|| !newEventTime`
        // saved events as all-day whenever the modal showed its 09:00
        // fallback without the field being touched (live walk bug 4).
        allDay: newEventAllDay,
        color: newEventColor,
        type: newEventType,
        location: newEventLocation,
        attendees: newEventAttendees.map(id => contacts.find(c => c.id === id)?.email || id),
        team_calendar_id: newEventTeamCalendarId || null,
        event_status: newEventStatus,
      };

      // Update in Google Calendar if it's a Google event
      if (editingEvent.googleEventId && googleConnected) {
        try {
          await googleCalendarService.updateEvent(
            editingEvent.googleEventId,
            updatedEvent,
            editingEvent.calendarId || 'primary'
          );
        } catch (error) {
          console.error('Failed to update Google Calendar event:', error);
        }
      }

      // Update in Outlook if it's an Outlook event
      if (editingEvent.outlookEventId && outlookConnected) {
        try {
          await outlookCalendarService.updateEvent(
            editingEvent.outlookEventId,
            updatedEvent,
            editingEvent.calendarId || 'primary'
          );
        } catch (error) {
          console.error('Failed to update Outlook Calendar event:', error);
        }
      }

      // Persist update to Supabase (non-blocking). updateEvent returns null on
      // failure (errors swallowed there), so branch on the result to surface it (#130).
      dataService.updateEvent(editingEvent.id, updatedEvent).then(saved => {
        if (!saved) toast.error("Couldn't save changes — check your connection and try again.");
      }).catch(err => {
        console.error('Failed to persist event update:', err);
        toast.error("Couldn't save changes — check your connection and try again.");
      });

      setEvents(prev => prev.map(ev =>
        ev.id === editingEvent.id ? updatedEvent : ev
      ));
      setEditingEvent(null);
    } else {
      // Create new event
      const newEvent: CalendarEvent = {
          id: crypto.randomUUID(),
          title: newEventTitle,
          start,
          end,
          color: newEventColor,
          calendarId: 'user',
          allDay: newEventAllDay,
          description: newEventDesc,
          location: newEventLocation,
          attendees: newEventAttendees.map(id => contacts.find(c => c.id === id)?.email || id),
          type: newEventType,
          event_status: newEventStatus,
          ...(newEventTeamCalendarId ? { team_calendar_id: newEventTeamCalendarId } : {}),
      };

      // Persist recurrence as an RRULE on the parent row so the series survives a
      // reload (#128). On the local/Supabase path this single row is expanded back
      // into instances on read; Google events keep their own server-side recurrence.
      if (newEventRecurrence !== 'none') {
        newEvent.recurrence_rule = RECURRENCE_RRULE[newEventRecurrence];
      }

      // Create in Google Calendar if connected. Team-calendar events stay in
      // Pulse (Supabase) so teammates can read them through RLS.
      if (googleConnected && !newEventTeamCalendarId) {
        try {
          const googleEvent = await googleCalendarService.createEvent(newEvent);
          newEvent.id = googleEvent.id;
          newEvent.googleEventId = googleEvent.googleEventId;
          newEvent.calendarId = googleEvent.calendarId;
        } catch (error) {
          console.error('Failed to create Google Calendar event:', error);
          // Still add locally even if Google sync fails
        }
      }

      // Persist to Supabase (non-blocking). dataService.createEvent swallows its
      // errors and returns null, so we branch on the result — not just .catch — to
      // surface a save failure and revert the optimistic row(s) instead of leaving
      // a phantom event that vanishes on the next reload (#130).
      if (!newEvent.googleEventId) {
        const revertOptimistic = () =>
          setEvents(prev => prev.filter(ev => ev.id !== newEvent.id && ev.recurrence_parent_id !== newEvent.id));
        dataService.createEvent(newEvent).then(saved => {
          if (saved) {
            setEvents(prev => prev.map(ev => ev.id === newEvent.id ? { ...ev, id: saved.id } : ev));
          } else {
            toast.error("Couldn't save event — check your connection and try again.");
            revertOptimistic();
          }
        }).catch(err => {
          console.error('Failed to persist event:', err);
          toast.error("Couldn't save event — check your connection and try again.");
          revertOptimistic();
        });
      }

      setEvents(prev => [...prev, newEvent]);

      // Generate recurring events if needed
      if (newEventRecurrence !== 'none') {
        const recurringEvents: CalendarEvent[] = [];
        const count = newEventRecurrence === 'daily' ? 30 : newEventRecurrence === 'weekly' ? 12 : 12;

        for (let i = 1; i <= count; i++) {
          const recurStart = new Date(start);
          const recurEnd = new Date(end);

          switch (newEventRecurrence) {
            case 'daily':
              recurStart.setDate(recurStart.getDate() + i);
              recurEnd.setDate(recurEnd.getDate() + i);
              break;
            case 'weekly':
              recurStart.setDate(recurStart.getDate() + (i * 7));
              recurEnd.setDate(recurEnd.getDate() + (i * 7));
              break;
            case 'monthly':
              recurStart.setMonth(recurStart.getMonth() + i);
              recurEnd.setMonth(recurEnd.getMonth() + i);
              break;
            case 'yearly':
              recurStart.setFullYear(recurStart.getFullYear() + i);
              recurEnd.setFullYear(recurEnd.getFullYear() + i);
              break;
          }

          recurringEvents.push({
            ...newEvent,
            id: `${newEvent.id}-${i}`,
            start: recurStart,
            end: recurEnd,
            // Optimistic virtual instance — mirrors what expandPersistedRecurring
            // regenerates on the next load (the real series lives on the parent row).
            recurrence_parent_id: newEvent.id,
            recurrence_rule: null,
          });
        }

        setEvents(prev => [...prev, ...recurringEvents]);
      }
    }

    setShowEventModal(false);
    resetForm();
  };

  const resetForm = () => {
    setNewEventTitle('');
    setNewEventDate('');
    setNewEventTime('');
    setNewEventEndTime('');
    setNewEventDesc('');
    setNewEventAttendees([]);
    setNewEventColor(EVENT_COLORS[0].class);
    setNewEventType('event');
    setNewEventRecurrence('none');
    // Reset to persisted default (not always '15min')
    setNewEventReminder((localStorage.getItem('cal_default_reminder') as ReminderTime | null) ?? '15min');
    setNewEventLocation('');
    setNewEventAllDay(false);
    setNewEventStatus('confirmed');
    setNewEventTeamCalendarId('');
    setEditingEvent(null);
  };

  // Fill the event form from an existing event (Edit in the detail view or
  // the context menu). Before this, both paths set only title/date/time/desc,
  // so saving an edit reset the end time to start + 1h, cleared the
  // location and attendees, and used the UTC date (wrong day for evening
  // events west of UTC).
  const loadEventIntoForm = (event: CalendarEvent) => {
    setEditingEvent(event);
    setNewEventTitle(event.title);
    setNewEventDate(toLocalDateParam(event.start));
    setNewEventTime(event.start.toTimeString().slice(0, 5));
    setNewEventEndTime(event.end.toTimeString().slice(0, 5));
    setNewEventAllDay(!!event.allDay);
    setNewEventDesc(event.description || '');
    setNewEventLocation(event.location || '');
    setNewEventAttendees((event.attendees ?? []).map(a => contacts.find(c => c.email === a)?.id ?? a));
    setNewEventColor(event.color);
    setNewEventType(event.type);
    if (event.event_status) setNewEventStatus(event.event_status);
    setNewEventTeamCalendarId(event.team_calendar_id ?? '');
  };

  // Filter events by search and type
  const filteredEvents = useMemo(() => {
    let filtered = events.filter(e => visibleCalendars.has(e.calendarId));

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(e =>
        e.title.toLowerCase().includes(query) ||
        e.description?.toLowerCase().includes(query) ||
        e.location?.toLowerCase().includes(query)
      );
    }

    if (filterEventType !== 'all') {
      filtered = filtered.filter(e => e.type === filterEventType);
    }

    return filtered;
  }, [events, visibleCalendars, searchQuery, filterEventType]);

  // Count for the masthead subtitle: events inside the range the current view
  // shows (week / day / month; year otherwise). Same window rules as the
  // .ics export count in the ⋯ menu.
  const eventsInViewCount = useMemo(() => {
    const ws = new Date(currentDate);
    const we = new Date(currentDate);
    if (viewMode === 'week' || viewMode === 'timeline') { ws.setDate(ws.getDate() - ws.getDay()); ws.setHours(0,0,0,0); we.setTime(ws.getTime()); we.setDate(ws.getDate() + 7); }
    else if (viewMode === 'day' || viewMode === 'today') { ws.setHours(0,0,0,0); we.setTime(ws.getTime()); we.setDate(ws.getDate() + 1); }
    else if (viewMode === 'month' || viewMode === 'agenda') { ws.setDate(1); ws.setHours(0,0,0,0); we.setTime(ws.getTime()); we.setMonth(ws.getMonth() + 1); }
    else { ws.setMonth(0, 1); ws.setHours(0,0,0,0); we.setTime(ws.getTime()); we.setFullYear(ws.getFullYear() + 1); }
    return filteredEvents.filter(e => e.start >= ws && e.start < we).length;
  }, [filteredEvents, currentDate, viewMode]);

  /**
   * Export the currently-visible events as an RFC 5545 .ics file.
   * Scope: events within the current view window (week, day, month, or all).
   */
  const exportAsICS = useCallback(() => {
    const pad = (n: number) => String(n).padStart(2, '0');

    // Determine the window to export
    const windowStart = new Date(currentDate);
    const windowEnd   = new Date(currentDate);
    if (viewMode === 'week') {
      windowStart.setDate(windowStart.getDate() - windowStart.getDay());
      windowStart.setHours(0, 0, 0, 0);
      windowEnd.setDate(windowStart.getDate() + 7);
    } else if (viewMode === 'day') {
      windowStart.setHours(0, 0, 0, 0);
      windowEnd.setDate(windowStart.getDate() + 1);
    } else if (viewMode === 'month') {
      windowStart.setDate(1); windowStart.setHours(0, 0, 0, 0);
      windowEnd.setMonth(windowEnd.getMonth() + 1); windowEnd.setDate(0);
    } else {
      windowStart.setFullYear(windowStart.getFullYear(), 0, 1);
      windowEnd.setFullYear(windowEnd.getFullYear(), 11, 31);
    }

    const scope = filteredEvents.filter(e =>
      e.start >= windowStart && e.start <= windowEnd
    );

    const label = viewMode === 'week'  ? `week-of-${windowStart.toISOString().slice(0,10)}` :
                  viewMode === 'day'   ? currentDate.toISOString().slice(0,10) :
                  viewMode === 'month' ? `${currentDate.getFullYear()}-${pad(currentDate.getMonth()+1)}` :
                  String(currentDate.getFullYear());

    downloadICS(scope, `pulse-calendar-${label}.ics`);
    setShowExportMenu(false);
  }, [currentDate, viewMode, filteredEvents]);

  /**
   * Free-time slots: working-hours windows (9 AM – 6 PM) where no visible
   * overlay member AND no user event is scheduled. Returned as 30-min slots
   * merged into contiguous blocks ≥ 30 min. Only computed for week/day views.
   */
  const freeTimeSlots = useMemo<{ start: Date; end: Date; dayLabel: string }[]>(() => {
    if (!showFreeTimeFinder) return [];
    if (viewMode !== 'week' && viewMode !== 'day') return [];

    const windowStart = new Date(currentDate);
    if (viewMode === 'week') {
      windowStart.setDate(windowStart.getDate() - windowStart.getDay());
    }
    const days = viewMode === 'week' ? 7 : 1;
    const WORK_START = 9;  // 9 AM
    const WORK_END   = 18; // 6 PM
    const SLOT_MIN   = 30; // minutes per slot chunk

    const allBusy = [...overlayEvents, ...filteredEvents.filter(e => !e.allDay).map(e => ({
      start: e.start, end: e.end,
    }))];

    const slots: { start: Date; end: Date; dayLabel: string }[] = [];

    for (let d = 0; d < days; d++) {
      const day = new Date(windowStart);
      day.setDate(day.getDate() + d);

      const dow = day.getDay();
      if (dow === 0 || dow === 6) continue; // skip weekends

      const dayLabel = day.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });

      // Collect busy intervals for this day
      const dayBusy = allBusy
        .filter(b => {
          const sd = new Date(b.start);
          return sd.getFullYear() === day.getFullYear() &&
                 sd.getMonth() === day.getMonth() &&
                 sd.getDate() === day.getDate();
        })
        .map(b => ({ s: b.start.getTime(), e: b.end.getTime() }));

      // Walk through 30-min slots in working hours
      let freeStart: Date | null = null;

      const totalSlots = ((WORK_END - WORK_START) * 60) / SLOT_MIN;
      for (let si = 0; si <= totalSlots; si++) {
        const slotMs = new Date(day).setHours(WORK_START, si * SLOT_MIN, 0, 0);
        const slotEnd = slotMs + SLOT_MIN * 60 * 1000;
        const isFree = si < totalSlots &&
          !dayBusy.some(b => b.s < slotEnd && b.e > slotMs);

        if (isFree && !freeStart) {
          freeStart = new Date(slotMs);
        } else if (!isFree && freeStart) {
          const end = new Date(slotMs);
          const durationMin = (end.getTime() - freeStart.getTime()) / 60000;
          if (durationMin >= 30) {
            slots.push({ start: freeStart, end, dayLabel });
          }
          freeStart = null;
        }
      }
    }

    return slots.slice(0, 8); // cap at 8 suggestions
  }, [showFreeTimeFinder, viewMode, currentDate, overlayEvents, filteredEvents]);

  // Get upcoming events (next 7 days)
  const upcomingEvents = useMemo(() => {
    const now = new Date();
    const weekFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    return filteredEvents
      .filter(e => e.start >= now && e.start <= weekFromNow)
      .sort((a, b) => a.start.getTime() - b.start.getTime())
      .slice(0, 10);
  }, [filteredEvents]);

  // Open event detail
  const openEventDetail = useCallback((event: CalendarEvent) => {
    setSelectedEvent(event);
    setEventDetailTab('details');
    setShowEventDetail(true);
  }, []);

  // URL state (Cockpit PR 1): keep cal_view / cal_date / cal_event in step,
  // open a linked event once it has loaded, and clear the params on unmount.
  const pendingUrlEventId = useRef<string | undefined>(initialUrlState.current.eventId);
  useEffect(() => {
    const id = pendingUrlEventId.current;
    if (!id) return;
    const ev = events.find(e => e.id === id);
    if (ev) {
      pendingUrlEventId.current = undefined;
      openEventDetail(ev);
    } else if (!eventsLoading) {
      pendingUrlEventId.current = undefined; // linked event is not in this account's calendar
    }
  }, [events, eventsLoading, openEventDetail]);
  useEffect(() => {
    if (pendingUrlEventId.current) return; // don't drop the linked id before it opens
    writeCalendarUrlState({ view: viewMode, date: currentDate, eventId: showEventDetail ? selectedEvent?.id : null, scene });
  }, [viewMode, currentDate, showEventDetail, selectedEvent, scene]);
  useEffect(() => () => writeCalendarUrlState(null), []);

  // Cockpit PR 2: event detail renders in a right rail on wide desktop (not in
  // the Day/Today view, which has its own rail). Same body as the modal.
  const [wideForRail, setWideForRail] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 1024px)').matches : false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setWideForRail(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  const showEventRail = wideForRail && !isMobile && viewMode !== 'today' && scene === 'schedule';

  const renderEventDetail = () => {
    if (!selectedEvent) return null;
    return (
      <>
                  {/* Cockpit PR 2: Pulse header (was a ${selectedEvent.color} banner). */}
                  <div className="cal-detail-head">
                    <div className="cal-detail-meta">
                      {(() => {
                        const typeMeta = allEventTypes.find(t => t.id === selectedEvent.type);
                        return (
                          <span className="cal-detail-pill" style={typeMeta ? ({ ['--cal-ev-hex' as string]: typeMeta.color } as React.CSSProperties) : undefined}>
                            {typeMeta && <i className={`fa-solid ${typeMeta.icon} cal-detail-pill-icon`} aria-hidden="true" />}
                            {typeMeta ? typeMeta.name : 'Event'}
                          </span>
                        );
                      })()}
                      {selectedEvent.source === 'google' && <span className="cal-detail-pill"><ExternalLink className="w-2.5 h-2.5" />Google</span>}
                      {selectedEvent.source === 'outlook' && <span className="cal-detail-pill"><Grid3X3 className="w-2.5 h-2.5" />Outlook</span>}
                      {/* Conflict badge — shown when this event overlaps a cross-provider duplicate */}
                      {syncConflicts.some(c => c.eventA.id === selectedEvent.id || c.eventB.id === selectedEvent.id) && (
                        <span className="cal-detail-pill cal-detail-pill-warn">
                          <AlertTriangle className="w-2.5 h-2.5" />
                          Possible duplicate
                        </span>
                      )}
                      <button onClick={() => setShowEventDetail(false)} className="cal-detail-close" aria-label="Close event details" title="Close (Esc)">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <h3 className="cal-detail-title">{selectedEvent.title}</h3>
                    <div className="cal-detail-when">
                      {selectedEvent.start.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                      {' · '}
                      {selectedEvent.allDay ? 'All day' : `${selectedEvent.start.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} – ${selectedEvent.end.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}
                    </div>
                  </div>
                  {/* Tab bar */}
                  <div className="cal-detail-tabs">
                    {(['details', 'attendees', 'comments'] as const).map(tab => (
                      <button
                        key={tab}
                        onClick={() => setEventDetailTab(tab)}
                        className={`cal-detail-tab${eventDetailTab === tab ? ' active' : ''}`}
                        aria-pressed={eventDetailTab === tab}
                      >
                        {tab === 'details' ? 'Details' : tab === 'attendees' ? 'Attendees' : 'Comments'}
                      </button>
                    ))}
                  </div>

                  <div className="p-6">
                    {/* ── DETAILS TAB ────────────────────────────────── */}
                    {eventDetailTab === 'details' && (
                    <div className="space-y-4">
                    {/* Time */}
                    <div className="flex items-center gap-3 text-sm">
                      <Clock className="text-zinc-400 w-5" />
                      <div className="dark:text-white">
                        {selectedEvent.allDay ? (
                          <span>All day</span>
                        ) : (
                          <span>
                            {selectedEvent.start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} -
                            {selectedEvent.end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        )}
                        <div className="text-zinc-500 text-xs">
                          {selectedEvent.start.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
                        </div>
                      </div>
                    </div>

                    {/* Meeting Link — Pulse Meet gets a native Join button; others open external */}
                    {selectedEvent.meetLink && (() => {
                      const link = selectedEvent.meetLink!;
                      const isPulseMeet = link.includes('/meet/pulse-');
                      const now = new Date();
                      const minsUntilStart = (selectedEvent.start.getTime() - now.getTime()) / 60000;
                      const isActive = minsUntilStart <= 15 && now < selectedEvent.end;
                      const roomName = isPulseMeet ? link.split('/meet/')[1] : null;

                      if (isPulseMeet) {
                        return (
                          <div className="space-y-2">
                            {/* Join button */}
                            <button
                              type="button"
                              onClick={() => { window.location.href = link; }}
                              className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-xl font-semibold text-sm transition-all ${
                                isActive
                                  ? 'bg-(--pulse-rose) hover:bg-(--pulse-rose-deep) text-white shadow-lg shadow-[0_8px_24px_rgba(244,63,94,0.20)]'
                                  : 'bg-(--pulse-rose-soft) hover:bg-(--pulse-rose-glow) text-(--pulse-rose) border border-(--pulse-rose-glow)'
                              }`}
                            >
                              <Video size={15} />
                              {isActive ? 'Join Now: Pulse Meet' : minsUntilStart > 0 ? `Join in ${Math.round(minsUntilStart)} min` : 'Join Pulse Meet'}
                            </button>
                            {/* Copy + room code row */}
                            <div className="flex items-center gap-2">
                              <span className="flex-1 text-[11px] text-zinc-400 dark:text-zinc-500 truncate font-mono">
                                {window.location.origin}{link}
                              </span>
                              <button
                                type="button"
                                onClick={() => navigator.clipboard.writeText(`${window.location.origin}${link}`).catch(() => {})}
                                title="Copy link"
                                className="shrink-0 p-1 rounded-sm text-zinc-400 hover:text-(--pulse-rose) transition"
                              >
                                <Copy size={12} />
                              </button>
                            </div>
                          </div>
                        );
                      }

                      // External provider link
                      const label = link.includes('meet.google') ? 'Join Google Meet' :
                                    link.includes('teams.microsoft') ? 'Join Teams Meeting' :
                                    link.includes('zoom.us') ? 'Join Zoom Meeting' :
                                    'Join Meeting';
                      return (
                        <div className="flex items-center gap-3 text-sm">
                          <Video className="text-zinc-400 w-5 shrink-0" />
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <a
                              href={link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-(--pulse-rose) hover:underline font-medium truncate"
                            >
                              {label}
                            </a>
                            <button
                              type="button"
                              onClick={() => navigator.clipboard.writeText(link).catch(() => {})}
                              title="Copy link"
                              className="shrink-0 w-6 h-6 flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
                            >
                              <Copy size={11} />
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Location */}
                    {selectedEvent.location && (
                      <div className="flex items-center gap-3 text-sm">
                        <MapPin className="text-zinc-400 w-5" />
                        <span className="dark:text-white">{selectedEvent.location}</span>
                      </div>
                    )}

                    {/* Organizer */}
                    {selectedEvent.organizer && (
                      <div className="flex items-center gap-3 text-sm">
                        <UserCog className="text-zinc-400 w-5" />
                        <span className="dark:text-white">
                          Organized by {selectedEvent.organizer.displayName || selectedEvent.organizer.email}
                        </span>
                      </div>
                    )}

                    {/* Attendees — avatar chips with response status */}
                    {selectedEvent.attendeesDetailed && selectedEvent.attendeesDetailed.length > 0 ? (
                      <div className="flex items-start gap-3 text-sm">
                        <Users className="text-zinc-400 w-5 mt-1" />
                        <div className="flex-1">
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-2">
                            {selectedEvent.attendeesDetailed.length} attendee{selectedEvent.attendeesDetailed.length !== 1 ? 's' : ''}
                            {' · '}{selectedEvent.attendeesDetailed.filter(a => a.responseStatus === 'accepted').length} accepted
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {selectedEvent.attendeesDetailed.map((attendee, i) => {
                              const name = attendee.displayName || attendee.email || '?';
                              const initials = name.split(' ').map((w: string) => w[0]).slice(0, 2).join('').toUpperCase();
                              const statusColor =
                                attendee.responseStatus === 'accepted'  ? 'ring-green-400' :
                                attendee.responseStatus === 'declined'  ? 'ring-red-400' :
                                attendee.responseStatus === 'tentative' ? 'ring-amber-400' :
                                'ring-zinc-300 dark:ring-zinc-600';
                              const isOrganizer = selectedEvent.organizer?.email && attendee.email === selectedEvent.organizer.email;
                              return (
                                <div key={i} title={`${name}: ${attendee.responseStatus || 'pending'}`} className="flex items-center gap-1.5">
                                  <div className={`w-7 h-7 rounded-full bg-zinc-100 dark:bg-zinc-800 ring-2 ${statusColor} ${isOrganizer ? 'shadow-[inset_0_0_0_1px_var(--cal-accent)]' : ''} flex items-center justify-center text-zinc-600 dark:text-zinc-300 text-[10px] font-bold shrink-0`}>
                                    {initials}
                                  </div>
                                  <span className="text-xs text-zinc-600 dark:text-zinc-300 max-w-[80px] truncate">{name.split(' ')[0]}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    ) : selectedEvent.attendees && selectedEvent.attendees.length > 0 && (
                      <div className="flex items-start gap-3 text-sm">
                        <Users className="text-zinc-400 w-5 mt-1" />
                        <div className="flex-1">
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-2">
                            {selectedEvent.attendees.length} attendee{selectedEvent.attendees.length !== 1 ? 's' : ''}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {selectedEvent.attendees.map((a, i) => {
                              const initials = a.split(/[@\s]/).filter(Boolean).map((w: string) => w[0]).slice(0, 2).join('').toUpperCase() || '?';
                              return (
                                <div key={i} title={a} className="flex items-center gap-1.5">
                                  <div className="w-7 h-7 rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-600 dark:text-zinc-300 text-[10px] font-bold shrink-0">
                                    {initials}
                                  </div>
                                  <span className="text-xs text-zinc-600 dark:text-zinc-300 max-w-[80px] truncate">{a.split('@')[0]}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Recurrence */}
                    {selectedEvent.recurrence && selectedEvent.recurrence.length > 0 && (
                      <div className="flex items-center gap-3 text-sm">
                        <Repeat className="text-zinc-400 w-5" />
                        <span className="dark:text-white text-zinc-600">Recurring event</span>
                      </div>
                    )}

                    {/* Reminders */}
                    {selectedEvent.reminders && !selectedEvent.reminders.useDefault && selectedEvent.reminders.overrides && (
                      <div className="flex items-start gap-3 text-sm">
                        <Bell className="text-zinc-400 w-5 mt-0.5" />
                        <div className="flex-1">
                          {selectedEvent.reminders.overrides.map((reminder, i) => (
                            <div key={i} className="text-zinc-500 text-xs">
                              {reminder.method === 'email' ? 'Email' : 'Notification'} - {reminder.minutes} min before
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Description */}
                    {selectedEvent.description && (
                      <div className="flex items-start gap-3 text-sm">
                        <AlignLeft className="text-zinc-400 w-5" />
                        <p className="text-zinc-600 dark:text-zinc-400 whitespace-pre-wrap">{selectedEvent.description}</p>
                      </div>
                    )}

                    {/* Open in Google Calendar */}
                    {selectedEvent.htmlLink && (
                      <div className="pt-2">
                        <a
                          href={selectedEvent.htmlLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-blue-500 hover:underline flex items-center gap-1"
                        >
                          <ExternalLink />
                          Open in Google Calendar
                        </a>
                      </div>
                    )}

                    </div>
                    )}

                    {/* ── ATTENDEES TAB ──────────────────────────────── */}
                    {eventDetailTab === 'attendees' && (
                      <RSVPPanel
                        eventId={selectedEvent.id}
                        // Real organizer check (#132): the manage UI (invite / remove)
                        // is gated to the event owner. A local event the user created
                        // has no external organizer; a synced event carries the
                        // organizer's email, so only a match grants organizer rights.
                        // (RLS independently enforces this server-side.)
                        isOrganizer={
                          !selectedEvent.organizer?.email ||
                          (!!currentUserEmail &&
                            selectedEvent.organizer.email.toLowerCase() === currentUserEmail.toLowerCase())
                        }
                      />
                    )}

                    {/* ── COMMENTS TAB ───────────────────────────────── */}
                    {eventDetailTab === 'comments' && (
                      <div className="min-h-[280px]">
                        <EventCommentThread
                          eventId={selectedEvent.id}
                          currentUserId={currentUserId}
                        />
                      </div>
                    )}

                    {/* Action Buttons — teammates' team-calendar events are
                        read-only (PR-104 "See only"), so they show a note. */}
                    {selectedEvent.readOnly ? (
                      <p className="cal-team-ro">
                        <span className="cal-team-ro-chip">SEE ONLY</span>
                        On {teamCalendars.find(c => c.id === selectedEvent.calendarId)?.name ?? 'a team calendar'}. Only its creator can edit or delete it.
                      </p>
                    ) : (
                    <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 flex gap-2">
                      <button
                        onClick={() => {
                          loadEventIntoForm(selectedEvent);
                          setShowEventDetail(false);
                          setShowEventModal(true);
                        }}
                        className="flex-1 px-4 py-2 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition flex items-center justify-center gap-2"
                      >
                        <Pen className="text-xs" /> Edit
                      </button>
                      <button
                        onClick={() => {
                          // Route through softDeleteEvent so all three deletion
                          // paths (keyboard, context menu, modal) share the
                          // same 6s deferred-undo window and remote-sync
                          // semantics.
                          softDeleteEvent(selectedEvent);
                          setSelectedEvent(null);
                          setShowEventDetail(false);
                        }}
                        className="px-4 py-2 bg-red-50 dark:bg-red-900/20 rounded-lg text-sm font-medium text-red-600 hover:bg-red-100 dark:hover:bg-red-900/40 transition flex items-center justify-center gap-2"
                      >
                        <Trash2 className="text-xs" /> Delete
                      </button>
                    </div>
                    )}
                  </div>
      </>
    );
  };

  // ─── Command palette registration ──────────────────────────────────────────
  // Calendar contributes view-switching, today, create-event, and a dynamic
  // event-finder provider. All scoped to 'calendar:*' so they unmount cleanly.

  const calendarStaticCommands = useMemo<PaletteCommand[]>(() => [
    {
      id: 'calendar-today',
      label: 'Go to Today',
      desc: 'Jump the calendar to the current date',
      kind: 'action',
      icon: 'fa-calendar-day',
      keywords: ['today', 'now', 'current'],
      run: () => handleToday(),
    },
    {
      id: 'calendar-create-event',
      label: 'Create New Event',
      desc: 'Open the event creation form',
      kind: 'action',
      icon: 'fa-plus',
      keywords: ['new', 'create', 'add', 'event', 'schedule'],
      run: () => setShowEventModal(true),
    },
    { id: 'calendar-view-today',  label: 'Switch to Today View',  desc: 'Calendar view', kind: 'action', icon: 'fa-bolt',           keywords: ['today', 'hybrid', 'focus'], run: () => setViewMode('today') },
    { id: 'calendar-view-month',  label: 'Switch to Month View',  desc: 'Calendar view', kind: 'action', icon: 'fa-calendar',       keywords: ['month'],  run: () => setViewMode('month') },
    { id: 'calendar-view-week',   label: 'Switch to Week View',   desc: 'Calendar view', kind: 'action', icon: 'fa-calendar-week',  keywords: ['week'],   run: () => setViewMode('week') },
    { id: 'calendar-view-day',    label: 'Switch to Day Grid',    desc: 'Calendar view', kind: 'action', icon: 'fa-calendar-day',   keywords: ['day'],    run: () => setViewMode('day') },
    { id: 'calendar-view-agenda', label: 'Switch to Agenda View', desc: 'Calendar view', kind: 'action', icon: 'fa-list',           keywords: ['agenda', 'list'], run: () => setViewMode('agenda') },
    { id: 'calendar-view-timeline', label: 'Switch to Timeline View', desc: 'Calendar view', kind: 'action', icon: 'fa-stream', keywords: ['timeline'], run: () => setViewMode('timeline') },
    { id: 'calendar-view-year',   label: 'Switch to Year View',   desc: 'Calendar view', kind: 'action', icon: 'fa-calendar-alt',   keywords: ['year', 'overview'], run: () => setViewMode('year') },
  ], [handleToday]);

  // Dynamic provider: matches events against the live query string. Returns
  // up to 8 results sorted by proximity to "now" so upcoming events float.
  const calendarEventProvider = useCallback((query: string): PaletteCommand[] => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const now = Date.now();
    return events
      .filter(ev =>
        ev.title.toLowerCase().includes(q) ||
        ev.location?.toLowerCase().includes(q) ||
        ev.description?.toLowerCase().includes(q)
      )
      .sort((a, b) => Math.abs(a.start.getTime() - now) - Math.abs(b.start.getTime() - now))
      .slice(0, 8)
      .map(ev => {
        const when = ev.start.toLocaleString(undefined, {
          month: 'short', day: 'numeric',
          hour: 'numeric', minute: '2-digit',
        });
        return {
          id: `calendar-event-${ev.id}`,
          label: ev.title,
          desc: when + (ev.location ? ` · ${ev.location}` : ''),
          kind: 'search' as const,
          icon: 'fa-calendar-check',
          group: 'Events',
          run: () => openEventDetail(ev),
        };
      });
  }, [events, openEventDetail]);

  useRegisterCommands('calendar:actions', { commands: calendarStaticCommands });
  useRegisterCommands('calendar:events',  { provider: calendarEventProvider });

  // Global section-action drain (Phase 3 of the palette globalization). A palette
  // command run from another view stashes { target:'calendar', action } in
  // sessionStorage and dispatches pulse:section-action. We fire the matching
  // in-section handler on both paths: the cold drain on mount (navigated in from
  // elsewhere — the event already fired before this component existed) and the
  // live listener (already on Calendar when the command runs). The intent is
  // removed the moment it's consumed so it can't re-fire on a later visit.
  useEffect(() => {
    const runAction = (action: string) => {
      if (action === 'create-event') setShowEventModal(true);
      else if (action === 'today') handleToday();
    };
    try {
      const raw = sessionStorage.getItem('pulse_pending_section_action');
      if (raw) {
        const intent = JSON.parse(raw) as { target?: string; action?: string };
        if (intent?.target === 'calendar' && intent.action) {
          sessionStorage.removeItem('pulse_pending_section_action');
          runAction(intent.action);
        }
      }
    } catch {}
    const onSectionAction = (e: Event) => {
      const detail = (e as CustomEvent<{ target?: string; action?: string }>).detail;
      if (detail?.target === 'calendar' && detail.action) {
        try { sessionStorage.removeItem('pulse_pending_section_action'); } catch {}
        runAction(detail.action);
      }
    };
    window.addEventListener('pulse:section-action', onSectionAction);
    return () => window.removeEventListener('pulse:section-action', onSectionAction);
  }, [handleToday]);

  /** Handle drag-to-reschedule from WeekView / DayView. Optimistically applies the
   *  new times locally and surfaces a 6s "Moved · Undo" toast; the Google Calendar
   *  and Supabase writes are deferred until the toast expires so an Undo click
   *  never round-trips through the backend. A second drag of the same event
   *  within the 6s window supersedes the first — the first move's persistence
   *  is committed eagerly and its toast dismissed, so an Undo on the surviving
   *  toast cannot overwrite the newer optimistic position.
   */
  const handleEventReschedule = useCallback((event: CalendarEvent, newStart: Date, newEnd: Date) => {
    if (event.readOnly) {
      toast.error('This is a teammate\'s event; only its creator can change it');
      return;
    }
    // Capture the original BEFORE superseding any prior op — event.start/end
    // here is the visible, post-prior-move position the user is dragging from.
    const originalStart = event.start;
    const originalEnd = event.end;
    supersedePendingOp(event.id);

    const updated: CalendarEvent = { ...event, start: newStart, end: newEnd };
    setEvents(prev => prev.map(ev => ev.id === event.id ? updated : ev));

    const commit = () => {
      if (event.googleEventId && event.source === 'google') {
        googleCalendarService.isConnected().then(stillConnected => {
          if (!stillConnected) return;
          googleCalendarService.updateEvent(
            event.googleEventId!,
            updated,
            event.calendarId || 'primary'
          ).catch(err => {
            // PR-105: a failed move used to be silent. Snap back and say so.
            console.error('Failed to reschedule Google Calendar event:', err);
            rollback();
            toast.error(`Couldn't move "${event.title}". It's back where it was.`, { id: `reschedule-failed-${event.id}` });
          });
        });
      }
      // Persist to Supabase only for locally-stored events (UUID id format).
      // Google-synced events use Google's own IDs which are not UUIDs.
      const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (UUID_RE.test(event.id)) {
        // PR-105: updateEvent resolves null on a Supabase error rather than
        // throwing, so check the result as well as catching.
        const failed = (err?: unknown) => {
          if (err) console.error('Failed to persist rescheduled event:', err);
          rollback();
          toast.error(`Couldn't move "${event.title}". It's back where it was.`, { id: `reschedule-failed-${event.id}` });
        };
        dataService.updateEvent(event.id, updated)
          .then(saved => { if (!saved) failed(); })
          .catch(failed);
      }
    };

    const rollback = () => setEvents(prev => prev.map(ev =>
      ev.id === event.id ? { ...ev, start: originalStart, end: originalEnd } : ev
    ));

    const timer = window.setTimeout(() => {
      if (pendingOpsRef.current.get(event.id)?.timer === timer) {
        pendingOpsRef.current.delete(event.id);
        commit();
      }
    }, 6000);

    const toastId = showUndoToast(`Moved "${event.title}"`, () => {
      const op = pendingOpsRef.current.get(event.id);
      if (op?.timer === timer) {
        window.clearTimeout(op.timer);
        pendingOpsRef.current.delete(event.id);
        rollback();
      }
    });

    pendingOpsRef.current.set(event.id, { toastId, timer, commit, rollback });
  }, [showUndoToast, supersedePendingOp]);

  persistRescheduleRef.current = handleEventReschedule;

  // ─── Needs you scene (Cockpit PR 3) ──────────────────────────────────────
  const needsYou = useCalendarNeedsYou(events, scene === 'needs', currentUserId);
  // Masthead count for the Team scene: every live event on my team calendars,
  // mine included (recurring instances count once per occurrence loaded).
  const teamEventCount = useMemo(
    () => events.filter(e => (e.readOnly || !!e.team_calendar_id) && !e.deleted_at).length,
    [events],
  );
  const [needsSelectedKey, setNeedsSelectedKey] = useState<string | null>(null);
  const selectNeedsItem = useCallback((item: NeedsYouItem) => {
    setNeedsSelectedKey(item.key);
    setSelectedEvent(item.event);
    setEventDetailTab('details');
  }, []);
  const applyNeedsMove = useCallback((move: ProposedMove) => {
    // Same path as a drag in the grid: undo toast, persistence, rollback.
    const current = events.find(ev => ev.id === move.event.id) ?? move.event;
    handleEventReschedule(current, move.start, move.end);
  }, [events, handleEventReschedule]);
  const openFromNeeds = useCallback((event: CalendarEvent) => {
    if (!isMobile) {
      setScene('schedule');
      setCurrentDate(event.start);
      if (viewModeRef.current === 'today' || viewModeRef.current === 'year') setViewMode('week');
    }
    openEventDetail(event);
  }, [isMobile, openEventDetail]);

  // Add attendee
  const addAttendee = useCallback((contactId: string) => {
    if (!newEventAttendees.includes(contactId)) {
      setNewEventAttendees(prev => [...prev, contactId]);
    }
  }, [newEventAttendees]);

  const removeAttendee = useCallback((contactId: string) => {
    setNewEventAttendees(prev => prev.filter(id => id !== contactId));
  }, []);

  // Context Menu Handlers
  const handleContextMenu = (e: React.MouseEvent, type: 'day' | 'event', date?: Date, eventId?: string) => {
    e.preventDefault();
    e.stopPropagation();

    // Calculate position relative to viewport with bounds checking
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const menuWidth = 200;
    const menuHeight = 180;

    let x = e.clientX;
    let y = e.clientY;

    // Adjust if menu would go off right edge
    if (x + menuWidth > viewportWidth) {
      x = viewportWidth - menuWidth - 10;
    }

    // Adjust if menu would go off bottom edge
    if (y + menuHeight > viewportHeight) {
      y = viewportHeight - menuHeight - 10;
    }

    setContextMenu({
      visible: true,
      x,
      y,
      type,
      date,
      eventId
    });
  };

  const closeContextMenu = () => {
    setContextMenu({ visible: false, x: 0, y: 0, type: 'day' });
  };

  // Close context menu when clicking outside
  useEffect(() => {
    const handleClick = () => closeContextMenu();
    if (contextMenu.visible) {
      document.addEventListener('click', handleClick);
      return () => document.removeEventListener('click', handleClick);
    }
  }, [contextMenu.visible]);

  const handleQuickEvent = () => {
    if (contextMenu.date) {
      setNewEventDate(contextMenu.date.toISOString().split('T')[0]);
      setShowEventModal(true);
    }
    closeContextMenu();
  };

  const handleEditEvent = () => {
    if (contextMenu.eventId) {
      const event = events.find(e => e.id === contextMenu.eventId);
      if (event?.readOnly) {
        toast.error('This is a teammate\'s event; only its creator can change it');
      } else if (event) {
        loadEventIntoForm(event);
        setShowEventModal(true);
      }
    }
    closeContextMenu();
  };

  const handleDeleteEvent = () => {
    if (contextMenu.eventId) {
      const eventId = contextMenu.eventId;
      const event = events.find(e => e.id === eventId);
      if (event) softDeleteEvent(event);
    }
    closeContextMenu();
  };

  const handleDuplicateEvent = () => {
    if (contextMenu.eventId) {
      const event = events.find(e => e.id === contextMenu.eventId);
      if (event) {
        const duplicated: CalendarEvent = {
          ...event,
          id: crypto.randomUUID(),
          title: `${event.title} (Copy)`,
        };
        setEvents(prev => [...prev, duplicated]);
      }
    }
    closeContextMenu();
  };

  const getVisibleEvents = () => filteredEvents;

  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const shortDays = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

  const getEventsForDate = (year: number, month: number, day: number) => {
    return getVisibleEvents().filter(e =>
      e.start.getFullYear() === year &&
      e.start.getMonth() === month &&
      e.start.getDate() === day
    );
  };

  const renderMiniMonth = (monthIndex: number) => {
    const year = currentDate.getFullYear();
    const firstDay = new Date(year, monthIndex, 1).getDay();
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const today = new Date();
    const isCurrentMonth = today.getFullYear() === year && today.getMonth() === monthIndex;

    return (
      <div
        key={monthIndex}
        className="bg-zinc-50 dark:bg-zinc-900/50 rounded-xl p-4 hover:bg-zinc-100 dark:hover:bg-zinc-800/50 transition cursor-pointer border border-transparent hover:border-zinc-200 dark:hover:border-zinc-700"
        onClick={() => {
          setCurrentDate(new Date(year, monthIndex, 1));
          setViewMode('month');
        }}
      >
        <h4 className={`text-sm font-semibold mb-3 ${isCurrentMonth ? 'text-blue-600 dark:text-blue-400' : 'text-zinc-700 dark:text-zinc-300'}`}>
          {monthNames[monthIndex]}
        </h4>
        <div className="grid grid-cols-7 gap-0.5 text-center">
          {shortDays.map((d, i) => (
            <div key={i} className="text-[9px] text-zinc-400 font-medium py-1">{d}</div>
          ))}
          {Array.from({ length: firstDay }).map((_, i) => (
            <div key={`empty-${i}`} className="text-[10px] py-1"></div>
          ))}
          {Array.from({ length: daysInMonth }).map((_, i) => {
            const day = i + 1;
            const isToday = isCurrentMonth && today.getDate() === day;
            const dayEvents = getEventsForDate(year, monthIndex, day);
            const hasAllDayEvents = dayEvents.some(e => e.allDay);
            const hasTimedEvents = dayEvents.some(e => !e.allDay);
            return (
              <div
                key={day}
                className={`text-[10px] py-1 rounded-full relative ${
                  isToday
                    ? 'bg-blue-600 text-white font-bold'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                }`}
              >
                {day}
                {/* Show indicators for events - all-day events get a yellow/gold dot, timed events get red */}
                {!isToday && (hasAllDayEvents || hasTimedEvents) && (
                  <div className="absolute -bottom-0.5 left-1/2 transform -translate-x-1/2 flex gap-0.5">
                    {hasAllDayEvents && (
                      <div className="w-1 h-1 rounded-full bg-amber-500" title="All-day event"></div>
                    )}
                    {hasTimedEvents && (
                      <div className="w-1 h-1 rounded-full bg-red-500" title="Timed event"></div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderMonthCell = (day: number) => {
    const date = new Date(currentDate.getFullYear(), currentDate.getMonth(), day);
    const dayEvents = getVisibleEvents().filter(e =>
        e.start.getDate() === day &&
        e.start.getMonth() === currentDate.getMonth() &&
        e.start.getFullYear() === currentDate.getFullYear()
    );

    // Separate all-day events from timed events
    const allDayEvents = dayEvents.filter(e => e.allDay);
    const timedEvents = dayEvents.filter(e => !e.allDay);

    return (
      <div
        key={day}
        className="min-h-[60px] sm:min-h-[80px] lg:min-h-[120px] border-b border-r border-zinc-100 dark:border-zinc-800 p-1 sm:p-1.5 lg:p-2 relative group hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition"
        onContextMenu={(e) => handleContextMenu(e, 'day', date)}
      >
        <span className={`text-xs sm:text-sm font-medium block mb-0.5 sm:mb-1 ${
            day === new Date().getDate() && currentDate.getMonth() === new Date().getMonth()
            ? 'text-blue-600 dark:text-blue-400'
            : 'text-zinc-400'
        }`}>
            {day}
        </span>
        <div className="space-y-0.5 sm:space-y-1">
            {/* All-day events first with distinct styling */}
            {allDayEvents.slice(0, 3).map(ev => (
                <div
                  key={ev.id}
                  className={`text-[8px] sm:text-[9px] lg:text-[10px] px-1 sm:px-1.5 py-0.5 sm:py-1 rounded-xs truncate cursor-pointer transition ${ev.color} text-white hover:opacity-90 ring-1 ring-white/40`}
                  onClick={(e) => { e.stopPropagation(); openEventDetail(ev); }}
                  onContextMenu={(e) => handleContextMenu(e, 'event', date, ev.id)}
                  title="All-day event"
                >
                    <Sun className="mr-0.5 sm:mr-1 text-[6px] sm:text-[8px] opacity-75 hidden sm:inline" />
                    <span className="truncate">{ev.title}</span>
                </div>
            ))}
            {/* Timed events */}
            {timedEvents.slice(0, 2).map(ev => (
                <div
                  key={ev.id}
                  className={`text-[8px] sm:text-[9px] lg:text-[10px] px-1 sm:px-1.5 py-0.5 sm:py-1 rounded-xs truncate cursor-pointer transition ${ev.color} text-white hover:opacity-90`}
                  onClick={(e) => { e.stopPropagation(); openEventDetail(ev); }}
                  onContextMenu={(e) => handleContextMenu(e, 'event', date, ev.id)}
                >
                    {ev.type === 'meet' && <Video className="mr-0.5 sm:mr-1 hidden sm:inline" />}
                    <span className="truncate">{ev.title}</span>
                </div>
            ))}
            {/* Show "more" indicator if there are additional events */}
            {(allDayEvents.length > 3 || timedEvents.length > 2) && (
              <div className="text-[8px] sm:text-[10px] text-zinc-400 dark:text-zinc-500 px-1">
                +{Math.max(0, allDayEvents.length - 3) + Math.max(0, timedEvents.length - 2)} more
              </div>
            )}
        </div>
      </div>
    );
  };

  // ── Stable callbacks for React.memo-wrapped sub-components ────────────────
  const handleCloseEventModal = useCallback(() => {
    setShowEventModal(false);
    setEditingEvent(null);
  }, []);

  const handleOpenInviteModal = useCallback((contact: Contact) => {
    setInviteContact(contact);
    setShowInviteModal(true);
  }, []);

  // Goal / meeting-prep / reschedule modal handlers moved to useCalendarAI:
  //   handleOpenGoalModal     -> openGoalModal
  //   handleCloseGoalModal    -> closeGoalModal
  //   handleSaveGoal          -> saveGoal
  //   handleDeleteGoal        -> deleteGoal
  //   handleCloseMeetingPrep  -> closeMeetingPrep
  //   handleCloseRescheduleModal -> closeRescheduleModal

  const handleFollowUpCreateAction = useCallback((suggestion: any) => {
    if (suggestion.type === 'event') {
      setNewEventTitle(suggestion.title);
      setNewEventDate(suggestion.suggestedTime.toISOString().split('T')[0]);
      setNewEventTime(
        `${suggestion.suggestedTime.getHours().toString().padStart(2, '0')}:${suggestion.suggestedTime.getMinutes().toString().padStart(2, '0')}`
      );
      setNewEventDesc(suggestion.description || '');
      setShowEventModal(true);
    }
    postMeetingService.markAsActioned(activeFollowUpPrompt!.id);
    setActiveFollowUpPrompt(null);
  }, [activeFollowUpPrompt]);

  const handleFollowUpDismiss = useCallback((id: string) => {
    postMeetingService.dismissFollowUp(id);
    setActiveFollowUpPrompt(null);
  }, []);

  const handleFollowUpSkip = useCallback((id: string) => {
    postMeetingService.dismissFollowUp(id);
    setActiveFollowUpPrompt(null);
  }, []);

  return (
    <div className={`pulse-calendar h-full flex-1 min-h-0 flex flex-col bg-white dark:bg-zinc-950 overflow-hidden animate-fade-in relative${focusMode ? ' cal-focus-mode' : ''}`}>

      <CalendarContextMenu
        contextMenu={contextMenu}
        handleQuickEvent={handleQuickEvent}
        setNewEventDate={setNewEventDate}
        setNewEventTime={setNewEventTime}
        setShowEventModal={setShowEventModal}
        closeContextMenu={closeContextMenu}
        handleEditEvent={handleEditEvent}
        handleDuplicateEvent={handleDuplicateEvent}
        handleDeleteEvent={handleDeleteEvent}
      />

      <EventCreationModal
        isOpen={showEventModal}
        editingEvent={editingEvent}
        newEventTitle={newEventTitle}
        onTitleChange={setNewEventTitle}
        newEventDate={newEventDate}
        onDateChange={setNewEventDate}
        newEventTime={newEventTime}
        onTimeChange={setNewEventTime}
        newEventEndTime={newEventEndTime}
        onEndTimeChange={setNewEventEndTime}
        newEventAllDay={newEventAllDay}
        onAllDayChange={setNewEventAllDay}
        newEventDesc={newEventDesc}
        onDescChange={setNewEventDesc}
        newEventLocation={newEventLocation}
        onLocationChange={setNewEventLocation}
        newEventColor={newEventColor}
        onColorChange={setNewEventColor}
        newEventType={newEventType}
        onTypeChange={setNewEventType}
        newEventRecurrence={newEventRecurrence}
        onRecurrenceChange={setNewEventRecurrence}
        newEventReminder={newEventReminder}
        onReminderChange={setAndPersistReminder}
        newEventAttendees={newEventAttendees}
        onAddAttendee={(id) => setNewEventAttendees(prev => [...prev, id])}
        onRemoveAttendee={(id) => setNewEventAttendees(prev => prev.filter(a => a !== id))}
        newEventStatus={newEventStatus}
        onStatusChange={setNewEventStatus}
        teamCalendars={teamCalendars}
        newEventTeamCalendarId={newEventTeamCalendarId}
        onTeamCalendarChange={setNewEventTeamCalendarId}
        allEventTypes={allEventTypes}
        contacts={contacts}
        autoDetectEventType={autoDetectEventType}
        onSubmit={handleCreateEvent}
        onClose={handleCloseEventModal}
        onOpenCustomTypesManager={() => setShowCustomTypesManager(true)}
      />

      {/* Event detail. Cockpit PR 2: one shared body (renderEventDetail) shown
          in a right rail beside the grid on wide desktop, or in the original
          centred modal on phone, tablet and the Day (Today) view. */}
      {showEventDetail && selectedEvent && !showEventRail && (
          <div className="absolute inset-0 z-50 bg-zinc-950/70 backdrop-blur-xs flex items-center justify-center animate-fade-in p-4">
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-md shadow-2xl animate-scale-in overflow-hidden max-h-[90vh] overflow-y-auto">
                  {renderEventDetail()}
              </div>
          </div>
      )}

      {/* Upcoming Events Panel */}
      {showUpcoming && (
          <div className="cal-upcoming-panel absolute right-0 top-0 bottom-0 w-80 bg-white dark:bg-zinc-950 border-l border-zinc-200 dark:border-zinc-800 shadow-2xl z-40 animate-slide-in-right flex flex-col">
            <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <h3 className="font-bold dark:text-white">Upcoming Events</h3>
              <button onClick={() => setShowUpcoming(false)} className="text-zinc-400 hover:text-zinc-600">
                <X />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {upcomingEvents.length === 0 ? (
                <div className="text-center text-zinc-500 py-8">
                  <CalendarCheck className="text-3xl mb-3 opacity-50" />
                  <p className="text-sm">No upcoming events</p>
                </div>
              ) : (
                upcomingEvents.map(event => (
                  <button
                    key={event.id}
                    onClick={() => openEventDetail(event)}
                    className="w-full text-left p-3 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-900 transition group"
                  >
                    <div className="flex items-start gap-3">
                      <div className={`w-3 h-3 rounded-full ${event.color} mt-1 shrink-0`}></div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium dark:text-white truncate">{event.title}</div>
                        <div className="text-xs text-zinc-500 mt-0.5">
                          {event.start.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                          {!event.allDay && ` at ${event.start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                        </div>
                      </div>
                      <ChevronRight className="text-zinc-300 group-hover:text-zinc-500 text-xs" />
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
      )}

      {/* Pulse Cockpit masthead (PR 1). Replaces the CalendarHeader + toolbar
          pair; CalendarHeader stays exported in CalendarViews.tsx. The ⋯ menu,
          AI and Settings buttons below are the same elements as before. */}
      <div className="cal-masthead">
        <div className="cal-masthead-row">
          <span className="cal-masthead-badge" aria-hidden="true"><CalendarDays className="w-3.5 h-3.5" /></span>
          <div className="cal-masthead-titles">
            <h1 className="cal-masthead-title">Calendar</h1>
            <div className="cal-masthead-sub">
              {scene === 'needs' ? (
                <>{needsYou.items.length} {needsYou.items.length === 1 ? 'needs' : 'need'} you · next 14 days</>
              ) : scene === 'team' ? (
                <>{teamCalendars.length} team {teamCalendars.length === 1 ? 'calendar' : 'calendars'} · {teamEventCount} {teamEventCount === 1 ? 'event' : 'events'} on them</>
              ) : scene === 'bookings' ? (
                <>{bookingCounts.pages} {bookingCounts.pages === 1 ? 'page' : 'pages'} · {bookingCounts.newBookings} new {bookingCounts.newBookings === 1 ? 'booking' : 'bookings'}</>
              ) : (
                <>
                  {formatCalendarRange(viewMode, currentDate)} · {eventsInViewCount} {eventsInViewCount === 1 ? 'event' : 'events'}
                  {conflicts.length > 0 && ` · ${conflicts.length} ${conflicts.length === 1 ? 'conflict' : 'conflicts'}`}
                </>
              )}
            </div>
          </div>
          <div className="flex-1" />

          {/* Search → opens the global ⌘K command palette (Calendar contributes
              event matches and view-switching commands while mounted). */}
          <button
            onClick={openCommandPalette}
            aria-label="Search events (⌘K)"
            title="Search events (⌘K)"
            className="cal-masthead-cmd"
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="cal-masthead-cmd-text">Search events, jump to a date…</span>
            <kbd className="cal-masthead-kbd">⌘K</kbd>
          </button>

          {/* Active-filter pill (only when a non-default filter is set) */}
          {filterEventType !== 'all' && (
            <button
              onClick={() => setFilterEventType('all')}
              aria-label={`Clear filter: ${EVENT_TYPES.find(t => t.id === filterEventType)?.name || filterEventType}`}
              className="flex items-center gap-1.5 px-2 py-1 rounded-md font-mono text-[10px] tracking-widest uppercase font-semibold bg-(--pulse-rose-soft) text-(--pulse-rose-text) border border-(--pulse-rose-glow) hover:bg-(--pulse-rose-glow) transition"
            >
              {EVENT_TYPES.find(t => t.id === filterEventType)?.name || filterEventType}
              <X className="w-2.5 h-2.5" />
            </button>
          )}

          {/* Active-search pill (only when a query is active) */}
          {searchQuery && (
            <button
              onClick={() => { setSearchInput(''); setSearchQuery(''); }}
              aria-label={`Clear search: ${searchQuery}`}
              className="flex items-center gap-1.5 px-2 py-1 rounded-md font-mono text-[10px] tracking-widest uppercase font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition max-w-[160px]"
            >
              <span className="truncate normal-case tracking-normal">{searchQuery}</span>
              <X className="w-2.5 h-2.5 shrink-0" />
            </button>
          )}

          {/* Distilled icon cluster — AI · Settings · Ellipsis */}
          <div className="flex items-center gap-1 ml-1">
            {/* AI Panel (⌘I) */}
            <button
              onClick={() => {
                setShowAIPanel(!showAIPanel);
                if (!showAIPanel && !analytics) handleRunAllAnalyses();
              }}
              aria-label="AI Calendar Assistant (⌘I)"
              title="AI Calendar Assistant (⌘I)"
              className={`w-8 h-8 flex items-center justify-center rounded-lg border transition ${showAIPanel ? 'bg-(--pulse-rose) border-(--pulse-rose) text-white shadow-[0_0_0_4px_rgba(244,63,94,0.12)]' : 'border-zinc-200 dark:border-zinc-800 text-zinc-400 hover:text-(--pulse-rose) hover:border-(--pulse-rose-soft)'}`}
            >
              <Wand2 className={`w-3.5 h-3.5 ${aiLoading ? 'animate-pulse' : ''}`} />
            </button>

            {/* Settings */}
            <button
              onClick={() => setShowCalendarSettings(!showCalendarSettings)}
              aria-label="Calendar Settings"
              title="Calendar Settings"
              className={`w-8 h-8 flex items-center justify-center rounded-lg border transition relative ${showCalendarSettings ? 'bg-zinc-900 dark:bg-white border-zinc-900 dark:border-white text-white dark:text-black' : 'border-zinc-200 dark:border-zinc-800 text-zinc-400 hover:text-zinc-900 dark:hover:text-white'}`}
            >
              <Settings className="w-3.5 h-3.5" />
              {/* Live sync dot — visible only when syncing or in error */}
              {(syncingGoogle || syncingOutlook || syncError) && (
                <span
                  className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full border border-white dark:border-zinc-950 ${
                    syncError ? 'bg-red-500' : 'bg-blue-500 animate-pulse'
                  }`}
                  aria-hidden="true"
                />
              )}
            </button>

            {/* ⋯ More menu — everything else, with text labels and shortcut hints */}
            <div className="relative">
              <button
                onClick={(e) => { e.stopPropagation(); setShowExportMenu(prev => !prev); }}
                aria-label="More options"
                title="More options"
                className={`w-8 h-8 flex items-center justify-center rounded-lg border transition ${showExportMenu ? 'bg-zinc-900 dark:bg-white border-zinc-900 dark:border-white text-white dark:text-black' : 'border-zinc-200 dark:border-zinc-800 text-zinc-400 hover:text-zinc-700 dark:hover:text-white'}`}
              >
                <Ellipsis className="w-3.5 h-3.5" />
              </button>
              {showExportMenu && (
                <div
                  className="absolute right-0 top-10 z-30 w-64 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-xl overflow-hidden"
                  onMouseDown={e => e.stopPropagation()}
                >
                  <div className="px-3 py-2 border-b border-zinc-100 dark:border-zinc-800">
                    <span className="font-mono text-[10px] tracking-widest uppercase font-semibold text-zinc-400">Panels</span>
                  </div>
                  <button
                    onClick={() => { setShowUpcoming(!showUpcoming); setShowExportMenu(false); }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-sm text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition text-left"
                  >
                    <span className="flex items-center gap-2.5"><Clock className="w-3.5 h-3.5 text-zinc-400" /> Upcoming events</span>
                  </button>
                  <button
                    onClick={() => { setShowTaskPanel(!showTaskPanel); setShowExportMenu(false); }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-sm text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition text-left"
                  >
                    <span className="flex items-center gap-2.5"><ListChecks className="w-3.5 h-3.5 text-zinc-400" /> Tasks</span>
                  </button>

                  <div className="px-3 py-2 border-y border-zinc-100 dark:border-zinc-800 mt-1">
                    <span className="font-mono text-[10px] tracking-widest uppercase font-semibold text-zinc-400">Filter</span>
                  </div>
                  <div className="px-3 py-2">
                    <select
                      value={filterEventType}
                      onChange={(e) => setFilterEventType(e.target.value)}
                      aria-label="Filter events by type"
                      className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2 py-1.5 text-xs outline-hidden dark:text-white focus:ring-2 focus:ring-(--pulse-rose) focus:border-transparent"
                    >
                      <option value="all">All event types</option>
                      {EVENT_TYPES.map(type => (
                        <option key={type.id} value={type.id}>{type.name}</option>
                      ))}
                    </select>
                  </div>

                  <div className="px-3 py-2 border-y border-zinc-100 dark:border-zinc-800 mt-1">
                    <span className="font-mono text-[10px] tracking-widest uppercase font-semibold text-zinc-400">Navigate</span>
                  </div>
                  <button
                    onClick={() => { setShowJumpToDate(prev => !prev); setShowExportMenu(false); }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-sm text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition text-left"
                  >
                    <span className="flex items-center gap-2.5"><CalendarDays className="w-3.5 h-3.5 text-zinc-400" /> Jump to date</span>
                    <kbd className="font-mono text-[10px] tracking-wider text-zinc-400">⌘J</kbd>
                  </button>
                  <button
                    onClick={() => { setFocusMode(prev => !prev); setShowExportMenu(false); }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-sm text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition text-left"
                  >
                    <span className="flex items-center gap-2.5"><Maximize2 className="w-3.5 h-3.5 text-zinc-400" /> {focusMode ? 'Exit focus mode' : 'Focus mode'}</span>
                    <kbd className="font-mono text-[10px] tracking-wider text-zinc-400">⌘F</kbd>
                  </button>
                  <button
                    onClick={() => { setShowShortcutsHelp(true); setShowExportMenu(false); }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-sm text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition text-left"
                  >
                    <span className="flex items-center gap-2.5"><HelpCircle className="w-3.5 h-3.5 text-zinc-400" /> Keyboard shortcuts</span>
                    <kbd className="font-mono text-[10px] tracking-wider text-zinc-400">?</kbd>
                  </button>

                  {(googleConnected || outlookConnected) && (
                    <>
                      <div className="px-3 py-2 border-y border-zinc-100 dark:border-zinc-800 mt-1">
                        <span className="font-mono text-[10px] tracking-widest uppercase font-semibold text-zinc-400">Sync</span>
                      </div>
                      <button
                        onClick={() => {
                          if (googleConnected) syncGoogleCalendar();
                          if (outlookConnected) syncOutlookCalendar();
                          setShowExportMenu(false);
                        }}
                        disabled={syncingGoogle || syncingOutlook}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-sm text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition text-left disabled:opacity-50"
                      >
                        <span className="flex items-center gap-2.5">
                          <RefreshCw className={`w-3.5 h-3.5 text-zinc-400 ${(syncingGoogle || syncingOutlook) ? 'animate-spin' : ''}`} />
                          {(syncingGoogle || syncingOutlook) ? 'Syncing…' : 'Sync now'}
                        </span>
                        {lastSynced && !(syncingGoogle || syncingOutlook) && (
                          <span className="font-mono text-[10px] tracking-wider text-zinc-400" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            {lastSynced.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                          </span>
                        )}
                      </button>
                    </>
                  )}

                  <div className="px-3 py-2 border-y border-zinc-100 dark:border-zinc-800 mt-1">
                    <span className="font-mono text-[10px] tracking-widest uppercase font-semibold text-zinc-400">Export</span>
                  </div>
                  <button
                    onClick={() => { exportAsICS(); setShowExportMenu(false); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition text-left"
                  >
                    <FileDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium">Export as .ics</div>
                      <div className="font-mono text-[10px] tracking-wider text-zinc-400 capitalize" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        Current {viewMode} · {filteredEvents.filter(e => {
                          const ws = new Date(currentDate);
                          const we = new Date(currentDate);
                          if (viewMode === 'week') { ws.setDate(ws.getDate() - ws.getDay()); ws.setHours(0,0,0,0); we.setDate(ws.getDate()+7); }
                          else if (viewMode === 'day') { ws.setHours(0,0,0,0); we.setDate(ws.getDate()+1); }
                          else if (viewMode === 'month') { ws.setDate(1); ws.setHours(0,0,0,0); we.setMonth(we.getMonth()+1); we.setDate(0); }
                          else { ws.setFullYear(ws.getFullYear(),0,1); we.setFullYear(we.getFullYear(),11,31); }
                          return e.start >= ws && e.start <= we;
                        }).length} events
                      </div>
                    </div>
                  </button>
                </div>
              )}
            </div>
          </div>
          {/* New Event — primary CTA, the only solid coral at rest */}
            <button
              onClick={() => {
                // Day view's own "New event" button is hidden (Cockpit PR 2), so
                // keep its behaviour: start the new event on the focused day.
                if (viewMode === 'today') setNewEventDate(toLocalDateParam(currentDate));
                setShowEventModal(true);
              }}
              className="cal-masthead-new"
            >
              <Plus className="w-3 h-3" />
              <span className="hidden sm:inline">New event</span>
            </button>
        </div>
        {/* Scene tabs (Cockpit PR 3-5). */}
        <div className="cal-scene-tabs" role="tablist" aria-label="Calendar scenes">
          <button type="button" role="tab" aria-selected={scene === 'schedule'}
            className={`cal-scene-tab${scene === 'schedule' ? ' is-active' : ''}`}
            onClick={() => setScene('schedule')}>Schedule</button>
          <button type="button" role="tab" aria-selected={scene === 'needs'}
            className={`cal-scene-tab${scene === 'needs' ? ' is-active' : ''}`}
            onClick={() => { setShowEventDetail(false); setScene('needs'); }}>
            Needs you
            {needsYou.items.length > 0 && <span className="cal-scene-count">{needsYou.items.length}</span>}
          </button>
          <button type="button" role="tab" aria-selected={scene === 'bookings'}
            className={`cal-scene-tab${scene === 'bookings' ? ' is-active' : ''}`}
            onClick={() => { setShowEventDetail(false); setScene('bookings'); }}>
            Bookings
            {bookingCounts.newBookings > 0 && <span className="cal-scene-count">{bookingCounts.newBookings}</span>}
          </button>
          <button type="button" role="tab" aria-selected={scene === 'team'}
            className={`cal-scene-tab${scene === 'team' ? ' is-active' : ''}`}
            onClick={() => { setShowEventDetail(false); setScene('team'); }}>
            Team
          </button>
        </div>
      </div>

      {scene === 'schedule' && <CalendarDateBar
        currentDate={currentDate}
        viewMode={viewMode}
        onPrev={handlePrev}
        onNext={handleNext}
        onToday={handleToday}
        onViewChange={(view) => setViewMode(view)}
      />}

      {/* Google reconnect banner — shown when the stored grant is stale/scope-short
          and only a consent reconnect can restore Calendar access. */}
      {googleNeedsReconnect && (
        <div className="mx-4 mt-3 flex items-center gap-3 rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-4 py-3">
          <Unplug className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-amber-900 dark:text-amber-200">
              Google Calendar disconnected
            </p>
            <p className="text-xs text-amber-700 dark:text-amber-300/80">
              Your Google permissions are out of date. Reconnect to restore calendar sync.
            </p>
          </div>
          <button
            onClick={reconnectGoogle}
            disabled={reconnecting}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 px-3 py-1.5 text-xs font-semibold text-white transition"
          >
            {reconnecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            {reconnecting ? 'Reconnecting…' : 'Reconnect Google'}
          </button>
        </div>
      )}

      {/* Sync conflict resolution banner */}
      {syncConflicts.length > 0 && (
        <ConflictResolutionBanner
          conflicts={syncConflicts}
          onKeepA={handleConflictKeepA}
          onKeepB={handleConflictKeepB}
          onDismiss={handleConflictDismiss}
        />
      )}

      {scene === 'needs' && (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <CalendarNeedsYou
            items={needsYou.items}
            loading={needsYou.loading}
            selectedKey={needsSelectedKey}
            onSelect={selectNeedsItem}
            onDone={needsYou.markDone}
            onSnooze={needsYou.snooze}
            onApplyMove={applyNeedsMove}
            onOpenEvent={openFromNeeds}
            renderFocal={renderEventDetail}
            allEvents={events}
            isMobile={isMobile}
            keyHandlerRef={needsKeyRef}
          />
        </div>
      )}

      {scene === 'bookings' && (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <CalendarBookings
            events={events}
            onOpenEvent={openFromNeeds}
            isMobile={isMobile}
            onCounts={setBookingCounts}
          />
        </div>
      )}

      {scene === 'team' && (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <CalendarTeam
            calendars={teamCalendars}
            events={events}
            currentUserId={currentUserId}
            onOpenEvent={openFromNeeds}
            onChanged={loadTeamCalendars}
            isMobile={isMobile}
          />
        </div>
      )}

      {/* Schedule scene stays mounted while another scene is open (keeps grid state). */}
      <div className={`flex-1 min-h-0 flex overflow-hidden${scene !== 'schedule' ? ' hidden' : ''}`}>
         <CalendarSidebar
           sidebarRef={sidebarRef}
           sidebarWidth={sidebarWidth}
           handleMouseDown={handleMouseDown}
           isResizing={isResizing}
           visibleCalendars={visibleCalendars}
           toggleCalendarVisibility={toggleCalendarVisibility}
           googleConnected={googleConnected}
           googleCalendars={googleCalendars}
           calendarColors={calendarColors}
           colorPickerOpenFor={colorPickerOpenFor}
           setColorPickerOpenFor={setColorPickerOpenFor}
           setCalendarColor={setCalendarColor}
           lastSynced={lastSynced}
           syncError={syncError}
           setShowCreateCalendarModal={setShowCreateCalendarModal}
           onNavigateToIntegrations={onNavigateToIntegrations}
           teams={teams}
           selectedTeam={selectedTeam}
           selectedTeamId={selectedTeamId}
           setSelectedTeamId={setSelectedTeamId}
           teamMembers={teamMembers}
           setShowTeamModal={setShowTeamModal}
           openEditTeam={openEditTeam}
           viewMode={viewMode}
           overlayMemberIds={overlayMemberIds}
           setOverlayMemberIds={setOverlayMemberIds}
           teamBusyOverlayEnabled={TEAM_BUSY_OVERLAY_ENABLED}
           setInviteContact={setInviteContact}
           setShowInviteModal={setShowInviteModal}
           showFreeTimeFinder={showFreeTimeFinder}
           setShowFreeTimeFinder={setShowFreeTimeFinder}
           freeTimeSlots={freeTimeSlots}
           setNewEventDate={setNewEventDate}
           setNewEventTime={setNewEventTime}
           setShowEventModal={setShowEventModal}
         />

         {/* Calendar Grid - Premium Views */}
         <div
           className="flex-1 min-h-0 flex flex-col overflow-hidden bg-white dark:bg-zinc-950 relative"
           onTouchStart={handleTouchStart}
           onTouchMove={handleTouchMove}
           onTouchEnd={handleTouchEnd}
           ref={(el) => {
             gridContainerRef.current = el;
             if (isMobile && el) {
               pullToRefresh.bindToElement(el);
             }
           }}
         >
             {/* Pull to Refresh Indicator */}
             {isMobile && (
               <PullToRefreshIndicator
                 pullDistance={pullToRefresh.pullDistance}
                 isRefreshing={pullToRefresh.isRefreshing}
                 progress={pullToRefresh.progress}
               />
             )}
             {viewMode === 'today' && (
               <CalendarTodayView
                 currentDate={currentDate}
                 events={filteredEvents}
                 conflicts={conflicts}
                 focusBlocks={focusBlocks}
                 aiReady={!!analytics}
                 onEventClick={openEventDetail}
                 onDateClick={(date) => {
                   setNewEventDate(date.toISOString().split('T')[0]);
                   setShowEventModal(true);
                 }}
                 onFocusDateChange={(date) => setCurrentDate(date)}
                 onOpenAIPanel={() => {
                   setShowAIPanel(true);
                   if (!analytics) handleRunAllAnalyses();
                 }}
               />
             )}

             {viewMode === 'year' && (
               <YearView
                 currentDate={currentDate}
                 events={filteredEvents}
                 onDateClick={(date) => {
                   setCurrentDate(date);
                   setViewMode('day');
                 }}
                 onEventClick={openEventDetail}
                 onViewChange={(view, date) => {
                   if (date) setCurrentDate(date);
                   setViewMode(view);
                 }}
                 weekStartsOn={weekStartsOn}
               />
             )}

             {viewMode === 'month' && (
               <MonthView
                 currentDate={currentDate}
                 events={filteredEvents}
                 loading={eventsLoading}
                 onDateClick={(date) => {
                   setNewEventDate(date.toISOString().split('T')[0]);
                   setShowEventModal(true);
                 }}
                 onEventClick={openEventDetail}
                 onShowMoreEvents={(date, events, origin) => {
                   setDayDetailDate(date);
                   setDayDetailEvents(events);
                   setDayDetailOrigin(origin ?? null);
                   setShowDayDetail(true);
                 }}
                 onEventReschedule={handleEventReschedule}
                 weekStartsOn={weekStartsOn}
                 showWeekNumbers={showWeekNumbers}
               />
             )}

             {/* Mobile swipe hint — shown once on first WeekView visit */}
             {showSwipeHint && viewMode === 'week' && isMobile && (
               <div
                 className="absolute bottom-20 left-1/2 -translate-x-1/2 z-30 pointer-events-none"
                 aria-live="polite"
               >
                 <div className="flex items-center gap-2.5 px-4 py-2.5 bg-(--pulse-ink) text-(--pulse-canvas) text-sm font-medium rounded-full shadow-xl animate-fade-in whitespace-nowrap">
                   {/* Inverse ink pill: the zinc classes rendered white-on-white live. */}
                   <ArrowLeftRight className="w-3.5 h-3.5 opacity-70" />
                   Swipe left or right to navigate weeks
                 </div>
               </div>
             )}

             {viewMode === 'week' && (
               <WeekView
                 currentDate={currentDate}
                 events={filteredEvents}
                 overlayEvents={overlayEvents}
                 onDateClick={(date) => {
                   setNewEventDate(date.toISOString().split('T')[0]);
                   if (date.getHours() > 0) {
                     setNewEventTime(`${date.getHours().toString().padStart(2, '0')}:00`);
                   }
                   setShowEventModal(true);
                 }}
                 onEventClick={openEventDetail}
                 onEventReschedule={handleEventReschedule}
                 weekStartsOn={weekStartsOn}
                 focusEvent={showEventDetail ? selectedEvent : null}
               />
             )}

             {viewMode === 'day' && (
               <DayView
                 currentDate={currentDate}
                 events={filteredEvents}
                 overlayEvents={overlayEvents}
                 onDateClick={(date) => {
                   setNewEventDate(date.toISOString().split('T')[0]);
                   if (date.getHours() > 0) {
                     setNewEventTime(`${date.getHours().toString().padStart(2, '0')}:00`);
                   }
                   setShowEventModal(true);
                 }}
                 onEventClick={openEventDetail}
                 onEventReschedule={handleEventReschedule}
               />
             )}

             {viewMode === 'agenda' && (
               <AgendaView
                 currentDate={currentDate}
                 events={filteredEvents}
                 onEventClick={openEventDetail}
                 onDateClick={(date) => {
                   setNewEventDate(date.toISOString().split('T')[0]);
                   setShowEventModal(true);
                 }}
               />
             )}

             {viewMode === 'timeline' && (
               <CalendarTimelineView
                 currentDate={currentDate}
                 events={filteredEvents}
                 onEventClick={openEventDetail}
               />
             )}
         </div>

         {/* Event detail rail (Cockpit PR 2) */}
         {showEventDetail && selectedEvent && showEventRail && (
           <aside className="cal-event-rail" aria-label="Event details">
             {renderEventDetail()}
           </aside>
         )}

         {/* Tasks Panel */}
         {showTaskPanel && (
             <div className="cal-task-panel w-80 bg-white dark:bg-zinc-950 border-l border-zinc-200 dark:border-zinc-800 p-6 animate-slide-in-right flex flex-col shadow-2xl z-20 absolute right-0 top-0 bottom-0 md:relative">
                 <div className="flex justify-between items-center mb-8">
                     <h3 className="font-mono text-[11px] font-semibold text-zinc-500 uppercase tracking-widest flex items-center gap-2">
                         Tasks
                     </h3>
                     <button onClick={() => setShowTaskPanel(false)} className="text-zinc-400 hover:text-zinc-900 dark:hover:text-white"><X /></button>
                 </div>

                 <div className="space-y-1">
                     {tasks.map(task => (
                         <div
                             key={task.id}
                             role="button"
                             tabIndex={0}
                             aria-pressed={task.completed}
                             aria-label={`Toggle task: ${task.title}`}
                             className="group flex items-start gap-3 p-3 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-900 transition cursor-pointer outline-hidden focus-visible:ring-2 focus-visible:ring-(--pulse-rose)"
                             onClick={() => toggleTask(task.id)}
                             onKeyDown={(e) => {
                                 if (e.key === 'Enter' || e.key === ' ') {
                                     e.preventDefault();
                                     toggleTask(task.id);
                                 }
                             }}
                         >
                             <div 
                                className={`mt-1 w-4 h-4 rounded-sm border flex items-center justify-center transition ${task.completed ? 'bg-zinc-900 dark:bg-white border-zinc-900 dark:border-white' : 'border-zinc-300 dark:border-zinc-600 group-hover:border-zinc-500'}`}
                             >
                                 {task.completed && <Check className="text-[10px] text-white dark:text-black" />}
                             </div>
                             <div className="flex-1">
                                 <div className={`text-sm ${task.completed ? 'text-zinc-400 line-through' : 'text-zinc-800 dark:text-zinc-200 font-medium'}`}>{task.title}</div>
                                 {task.dueDate && !task.completed && (
                                     <div className="text-xs mt-1 text-zinc-500">
                                         {task.dueDate.toLocaleDateString()}
                                     </div>
                                 )}
                             </div>
                         </div>
                     ))}
                     {tasks.length === 0 && (
                         <p className="text-sm text-zinc-400 text-center py-6">No tasks yet.</p>
                     )}
                 </div>
             </div>
         )}
      </div>

      <CalendarInlineModals
        showTeamModal={showTeamModal}
        setShowTeamModal={setShowTeamModal}
        editingTeam={editingTeam}
        resetTeamForm={resetTeamForm}
        newTeamName={newTeamName}
        setNewTeamName={setNewTeamName}
        newTeamColor={newTeamColor}
        setNewTeamColor={setNewTeamColor}
        contacts={contacts}
        newTeamMembers={newTeamMembers}
        setNewTeamMembers={setNewTeamMembers}
        teams={teams}
        handleDeleteTeam={handleDeleteTeam}
        handleUpdateTeam={handleUpdateTeam}
        handleCreateTeam={handleCreateTeam}
        showInviteModal={showInviteModal}
        setShowInviteModal={setShowInviteModal}
        inviteContact={inviteContact}
        setInviteContact={setInviteContact}
        handleSendInvite={handleSendInvite}
        showCreateCalendarModal={showCreateCalendarModal}
        setShowCreateCalendarModal={setShowCreateCalendarModal}
        newCalendarName={newCalendarName}
        setNewCalendarName={setNewCalendarName}
        newCalendarDescription={newCalendarDescription}
        setNewCalendarDescription={setNewCalendarDescription}
        handleCreateGoogleCalendar={handleCreateGoogleCalendar}
        creatingCalendar={creatingCalendar}
      />

      <CalendarSettingsPanel
        showCalendarSettings={showCalendarSettings}
        setShowCalendarSettings={setShowCalendarSettings}
        viewMode={viewMode}
        setViewMode={setViewMode}
        weekStartsOn={weekStartsOn}
        setWeekStartsOn={setWeekStartsOn}
        showWeekNumbers={showWeekNumbers}
        setShowWeekNumbers={setShowWeekNumbers}
        googleConnected={googleConnected}
        syncGoogleCalendar={syncGoogleCalendar}
        syncingGoogle={syncingGoogle}
        lastSynced={lastSynced}
        onNavigateToIntegrations={onNavigateToIntegrations}
        outlookConnected={outlookConnected}
        outlookUserEmail={outlookUserEmail}
        outlookError={outlookError}
        syncOutlookCalendar={syncOutlookCalendar}
        syncingOutlook={syncingOutlook}
        disconnectOutlook={disconnectOutlook}
        connectOutlook={connectOutlook}
        newEventReminder={newEventReminder}
        setAndPersistReminder={setAndPersistReminder}
        newEventColor={newEventColor}
        setNewEventColor={setNewEventColor}
        onOpenBookings={() => { setShowCalendarSettings(false); setShowEventDetail(false); setScene('bookings'); }}
      />

      <CalendarAIPanel
        showAIPanel={showAIPanel}
        onClose={() => setShowAIPanel(false)}
        aiPanelTab={aiPanelTab}
        onTabChange={setAIPanelTab}
        aiLoading={aiLoading}
        naturalLanguageInput={naturalLanguageInput}
        onNaturalLanguageChange={setNaturalLanguageInput}
        onNaturalLanguageSubmit={handleNaturalLanguageSubmit}
        onGetSuggestions={handleGetSuggestions}
        onSuggestFocusBlocks={handleSuggestFocusBlocks}
        onDetectConflicts={handleDetectConflicts}
        onAnalyzeTravelBuffers={handleAnalyzeTravelBuffers}
        onAddFocusBlock={handleAddFocusBlock}
        onSmartReschedule={handleSmartReschedule}
        schedulingSuggestions={schedulingSuggestions}
        focusBlocks={focusBlocks}
        conflicts={conflicts}
        travelBuffers={travelBuffers}
        onOpenEventModal={() => setShowEventModal(true)}
        onSetNewEventDate={setNewEventDate}
        onSetNewEventTime={setNewEventTime}
        onSetNewEventEndTime={setNewEventEndTime}
        onSetNewEventTitle={setNewEventTitle}
        onSetNewEventDesc={setNewEventDesc}
        onSetNewEventLocation={setNewEventLocation}
        onSetNewEventType={setNewEventType}
        relationshipInsights={relationshipInsights}
        onAnalyzeRelationships={handleAnalyzeRelationships}
        onOpenInviteModal={handleOpenInviteModal}
        analytics={analytics}
        onGenerateAnalytics={handleGenerateAnalytics}
        goals={goals}
        goalAlignments={goalAlignments}
        showGoalModal={showGoalModal}
        editingGoal={editingGoal}
        onOpenGoalModal={openGoalModal}
        onCloseGoalModal={closeGoalModal}
        onSaveGoal={saveGoal}
        onDeleteGoal={deleteGoal}
        onAnalyzeGoalAlignment={handleAnalyzeGoalAlignment}
        showMeetingPrepModal={showMeetingPrepModal}
        meetingPrep={meetingPrep}
        prepEvent={prepEvent}
        onCloseMeetingPrep={closeMeetingPrep}
        showRescheduleModal={showRescheduleModal}
        rescheduleEvent={rescheduleEvent}
        rescheduleOptions={rescheduleOptions}
        onCloseRescheduleModal={closeRescheduleModal}
        onApplyReschedule={handleApplyReschedule}
        activeFollowUpPrompt={activeFollowUpPrompt}
        onFollowUpCreateAction={handleFollowUpCreateAction}
        onFollowUpDismiss={handleFollowUpDismiss}
        onFollowUpSkip={handleFollowUpSkip}
      />

      {/* Custom Event Types Manager */}
      {showCustomTypesManager && (
        <CustomEventTypesManager
          onClose={() => setShowCustomTypesManager(false)}
          onTypesChanged={refreshCustomTypes}
        />
      )}

      {/* Calendar's command-palette UI lives at the App level now —
          see GlobalCommandPalette + useRegisterCommands('calendar:*'). */}

      {/* Keyboard Shortcuts Help — ? */}
      <ShortcutsHelp
        isOpen={showShortcutsHelp}
        onClose={() => setShowShortcutsHelp(false)}
      />

      {/* Jump to Date — Cmd+J */}
      <JumpToDate
        isOpen={showJumpToDate}
        currentDate={currentDate}
        onClose={() => setShowJumpToDate(false)}
        onJump={(date) => {
          setCurrentDate(date);
          // Switch to day view so the jumped date is front-and-centre
          setViewMode('day');
        }}
      />

      {/* Day detail modal — opened by +N more in Month view. Origin-aware entry. */}
      <DayDetailModal
        show={showDayDetail}
        date={dayDetailDate}
        events={dayDetailEvents}
        origin={dayDetailOrigin}
        onClose={() => setShowDayDetail(false)}
        onEventClick={(event) => {
          setShowDayDetail(false);
          openEventDetail(event);
        }}
        onCreateEvent={() => {
          if (dayDetailDate) {
            setNewEventDate(dayDetailDate.toISOString().split('T')[0]);
            setShowDayDetail(false);
            setShowEventModal(true);
          }
        }}
      />

      {/* Focus mode banner — visible only while focusMode is active.
          Coral signal: focus mode IS active state, matches the cal-focus-mode top stripe. */}
      {focusMode && (
        <div
          className="fixed bottom-[calc(1rem+var(--pulse-bottom-bar))] left-1/2 -translate-x-1/2 z-9996 flex items-center gap-3 px-4 py-2 rounded-full bg-(--pulse-rose) text-white font-mono text-[11px] tracking-widest uppercase font-semibold shadow-[0_4px_24px_rgba(244,63,94,0.30)]"
          role="status"
          aria-live="polite"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          Focus mode · sidebars hidden
          <button
            onClick={() => setFocusMode(false)}
            aria-label="Exit focus mode"
            className="ml-1 opacity-70 hover:opacity-100 transition-opacity"
          >
            <X className="w-3.5 h-3.5" />
          </button>
          <span className="opacity-60 ml-1 normal-case tracking-wider">⌘F or Esc</span>
        </div>
      )}
    </div>
  );
};

export default Calendar;