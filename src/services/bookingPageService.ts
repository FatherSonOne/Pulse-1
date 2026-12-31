/**
 * bookingPageService.ts
 *
 * Manages booking pages (Calendly-style public scheduling).
 * Public functions (getBookingPage, getAvailableSlots, confirmBooking)
 * work without auth so they can be called from the public /book/:slug route.
 */

import { supabase } from './supabase';

// ── Types ────────────────────────────────────────────────────────────────────

export interface AvailabilityWindow {
  day: number;    // 0 = Sunday … 6 = Saturday
  start: string;  // 'HH:MM'
  end: string;    // 'HH:MM'
}

export interface BookingPage {
  id: string;
  user_id: string;
  slug: string;
  title: string;
  description: string | null;
  duration_minutes: number;
  buffer_before: number;
  buffer_after: number;
  availability_windows: AvailabilityWindow[];
  timezone: string;
  video_type: 'pulse' | 'zoom' | 'meet' | 'teams' | 'none';
  is_active: boolean;
  created_at: string;
}

export interface BookingPageConfig {
  slug: string;
  title: string;
  description?: string;
  duration_minutes?: number;
  buffer_before?: number;
  buffer_after?: number;
  availability_windows?: AvailabilityWindow[];
  timezone?: string;
  video_type?: BookingPage['video_type'];
}

export interface TimeSlot {
  start: Date;
  end: Date;
}

export interface BookerInfo {
  name: string;
  email: string;
  notes?: string;
}

export interface BookingRequest {
  id: string;
  page_id: string;
  booker_name: string;
  booker_email: string;
  booker_notes: string | null;
  proposed_start: string;
  proposed_end: string;
  status: 'pending' | 'confirmed' | 'cancelled';
  event_id: string | null;
  created_at: string;
}

// ── Default availability ──────────────────────────────────────────────────────

const DEFAULT_WINDOWS: AvailabilityWindow[] = [
  { day: 1, start: '09:00', end: '17:00' },
  { day: 2, start: '09:00', end: '17:00' },
  { day: 3, start: '09:00', end: '17:00' },
  { day: 4, start: '09:00', end: '17:00' },
  { day: 5, start: '09:00', end: '17:00' },
];

// ── CRUD ─────────────────────────────────────────────────────────────────────

function sanitizeSlug(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

export async function createBookingPage(config: BookingPageConfig): Promise<BookingPage> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const slug = sanitizeSlug(config.slug);
  if (slug.length < 3) throw new Error('Slug must be at least 3 characters (letters, numbers, hyphens only).');

  const { data, error } = await supabase
    .from('booking_pages')
    .insert({
      user_id:              user.id,
      slug,
      title:                config.title,
      description:          config.description ?? null,
      duration_minutes:     config.duration_minutes ?? 30,
      buffer_before:        config.buffer_before ?? 0,
      buffer_after:         config.buffer_after ?? 0,
      availability_windows: config.availability_windows ?? DEFAULT_WINDOWS,
      // PR-103: a real IANA zone, so the server can build slots in the owner's hours.
      timezone:             config.timezone ?? browserTimeZone(),
      video_type:           config.video_type ?? 'pulse',
      is_active:            true,
    })
    .select('*')
    .single();

  if (error) throw error;
  return data as BookingPage;
}

export async function getMyBookingPages(): Promise<BookingPage[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];

  const { data, error } = await supabase
    .from('booking_pages')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as BookingPage[];
}

/** Public — no auth required */
export async function getBookingPage(slug: string): Promise<BookingPage | null> {
  const { data, error } = await supabase
    .from('booking_pages')
    .select('*')
    .eq('slug', slug)
    .eq('is_active', true)
    .single();

  if (error) return null;
  return data as BookingPage;
}

export async function updateBookingPage(
  id: string,
  changes: Partial<BookingPageConfig & { is_active: boolean }>,
): Promise<void> {
  const { error } = await supabase
    .from('booking_pages')
    .update(changes)
    .eq('id', id);
  if (error) throw error;
}

export async function deleteBookingPage(id: string): Promise<void> {
  const { error } = await supabase.from('booking_pages').delete().eq('id', id);
  if (error) throw error;
}

// ── Slot generation ───────────────────────────────────────────────────────────

/** The browser's IANA time zone, e.g. "America/New_York". Falls back to UTC. */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** The visitor's local calendar day as a [from, to) pair of instants. */
export function localDayRange(date: string): { from: Date; to: Date } {
  const from = new Date(date + 'T00:00:00');
  const to = new Date(from);
  to.setDate(to.getDate() + 1);
  return { from, to };
}

/**
 * Returns the free time slots that start on the visitor's local `date`
 * (YYYY-MM-DD). Public: no auth required.
 *
 * PR-032 / PR-103: the slots are worked out on the server by
 * `get_booking_slots`, in the page's own time zone, minus the owner's calendar
 * events, buffers, earlier bookings and past times. An anonymous visitor
 * cannot read the owner's calendar, so this cannot be done in the browser.
 * `confirm_booking` enforces the same rule when the booking is saved.
 */
export async function getAvailableSlots(slug: string, date: string): Promise<TimeSlot[]> {
  const { from, to } = localDayRange(date);
  if (Number.isNaN(from.getTime())) return [];

  const { data, error } = await supabase.rpc('get_booking_slots', {
    p_slug: slug,
    p_from: from.toISOString(),
    p_to: to.toISOString(),
  });

  if (error) {
    console.error('[bookingPageService] get_booking_slots failed:', error);
    return [];
  }

  return ((data ?? []) as Array<{ slot_start: string; slot_end: string }>)
    .map(row => ({ start: new Date(row.slot_start), end: new Date(row.slot_end) }))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

// ── Booking confirmation ──────────────────────────────────────────────────────

export interface BookingResult {
  request: BookingRequest;
  /** True when the server-side confirmation email was actually sent. */
  emailSent: boolean;
}

/** Pull the typed error code out of a FunctionsHttpError (non-2xx) response body. */
async function extractFnErrorCode(error: unknown): Promise<string | null> {
  try {
    const ctx = (error as { context?: { json?: () => Promise<{ error?: string }> } })?.context;
    if (ctx && typeof ctx.json === 'function') {
      const body = await ctx.json();
      return body?.error ?? null;
    }
  } catch { /* body already consumed or not JSON */ }
  return null;
}

/**
 * Confirms a booking via the public `book-slot` edge function. The function runs
 * entirely server-side: it atomically claims the slot (DB-level unique lock) and
 * creates the organiser's calendar event via the confirm_booking RPC, then sends
 * the booker a confirmation email. The anon client can no longer write the
 * organiser's calendar directly (that path was RLS-blocked and silently failing).
 *
 * Throws Error('SLOT_TAKEN') when the slot was already booked so the UI can
 * prompt for another time. (#131)
 */
export async function confirmBooking(
  pageId: string,
  slot: TimeSlot,
  booker: BookerInfo,
): Promise<BookingResult> {
  const { data, error } = await supabase.functions.invoke('book-slot', {
    body: {
      page_id: pageId,
      start:   slot.start.toISOString(),
      end:     slot.end.toISOString(),
      name:    booker.name,
      email:   booker.email,
      notes:   booker.notes ?? null,
    },
  });

  if (error) {
    const code = await extractFnErrorCode(error);
    if (code === 'slot_taken') throw new Error('SLOT_TAKEN');
    throw new Error(code || (error as Error).message || 'BOOKING_FAILED');
  }
  if (!data?.ok) {
    if (data?.error === 'slot_taken') throw new Error('SLOT_TAKEN');
    throw new Error(data?.error || 'BOOKING_FAILED');
  }

  return { request: data.request as BookingRequest, emailSent: !!data.emailSent };
}

export async function getBookingRequests(pageId: string): Promise<BookingRequest[]> {
  const { data, error } = await supabase
    .from('booking_requests')
    .select('*')
    .eq('page_id', pageId)
    .order('proposed_start', { ascending: true });

  if (error) throw error;
  return (data ?? []) as BookingRequest[];
}

/**
 * Calendar Cockpit PR 3 (Needs you): confirmed bookings made on any of the
 * signed-in owner's pages since `since`. Reads under the
 * booking_requests_owner_read policy. Part of PR-031 (the owner had no
 * notice or list of new bookings).
 */
export async function getRecentBookingsForOwner(
  since: Date,
): Promise<Array<BookingRequest & { page_title: string; page_slug: string }>> {
  const pages = await getMyBookingPages();
  if (pages.length === 0) return [];
  const byId = new Map(pages.map(p => [p.id, p]));

  const { data, error } = await supabase
    .from('booking_requests')
    .select('*')
    .in('page_id', pages.map(p => p.id))
    .eq('status', 'confirmed')
    .gte('created_at', since.toISOString())
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) throw error;
  return ((data ?? []) as BookingRequest[]).map(r => ({
    ...r,
    page_title: byId.get(r.page_id)?.title ?? 'Booking page',
    page_slug: byId.get(r.page_id)?.slug ?? '',
  }));
}
