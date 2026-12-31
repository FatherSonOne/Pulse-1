-- PR-032 + PR-103: the public booking page offers and accepts only free times.
--
-- Before: the page computed slots in the visitor's browser. Visitors are
-- anonymous and calendar_events is owner-only, so the busy list was always
-- empty and taken times were offered. Slots were built in the visitor's time
-- zone; booking_pages.timezone (default the literal 'local') was never used.
-- confirm_booking() checked neither the owner's calendar nor the page's hours.
--
-- Approved by Frankie 2026-12-30 ("Check when showing and saving").
--
-- After:
--   get_booking_slots(slug, from, to)  free slots only, built in the page's own
--                                      time zone; returns start and end, never
--                                      any event detail.
--   confirm_booking(...)               refuses a time get_booking_slots does
--                                      not offer (raises slot_taken).
--   booking_pages.timezone             'local' becomes a real IANA zone.
-- Additive and idempotent. Undo notes are at the end of this file.

-- 1. A page's usable time zone. Anything that is not a known IANA name falls back to UTC.
CREATE OR REPLACE FUNCTION public.booking_page_timezone(p_timezone text)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $fn$
  SELECT COALESCE(
    (SELECT name FROM pg_timezone_names WHERE name = p_timezone LIMIT 1),
    'UTC'
  )
$fn$;

-- The only value ever stored so far is the placeholder 'local'. Frankie approved
-- America/New_York for existing pages; new pages store the owner's browser zone.
UPDATE public.booking_pages
SET timezone = 'America/New_York'
WHERE timezone IS NULL OR timezone = 'local';

-- 2. Free slots, worked out on the server.
CREATE OR REPLACE FUNCTION public.get_booking_slots(
  p_slug text,
  p_from timestamptz,
  p_to   timestamptz
)
RETURNS TABLE (slot_start timestamptz, slot_end timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_page   public.booking_pages;
  v_tz     text;
  v_day    date;
  v_last   date;
  v_window jsonb;
  v_w_end  timestamptz;
  v_cur    timestamptz;
  v_end    timestamptz;
  v_dur    interval;
  v_before interval;
  v_after  interval;
  v_step   interval;
BEGIN
  IF p_slug IS NULL OR p_from IS NULL OR p_to IS NULL
     OR p_to <= p_from OR p_to - p_from > interval '32 days' THEN
    RETURN;
  END IF;

  SELECT * INTO v_page FROM public.booking_pages WHERE slug = p_slug AND is_active;
  IF NOT FOUND THEN RETURN; END IF;

  v_dur    := make_interval(mins => COALESCE(v_page.duration_minutes, 30));
  v_before := make_interval(mins => GREATEST(COALESCE(v_page.buffer_before, 0), 0));
  v_after  := make_interval(mins => GREATEST(COALESCE(v_page.buffer_after, 0), 0));
  IF v_dur <= interval '0' THEN RETURN; END IF;
  -- Same grid the page has always used: one slot every duration + buffers.
  v_step := v_dur + v_before + v_after;

  v_tz   := public.booking_page_timezone(v_page.timezone);
  v_day  := (p_from AT TIME ZONE v_tz)::date;
  v_last := (p_to   AT TIME ZONE v_tz)::date;

  WHILE v_day <= v_last LOOP
    FOR v_window IN
      SELECT value FROM jsonb_array_elements(COALESCE(
        v_page.availability_windows,
        '[{"day":1,"start":"09:00","end":"17:00"},{"day":2,"start":"09:00","end":"17:00"},{"day":3,"start":"09:00","end":"17:00"},{"day":4,"start":"09:00","end":"17:00"},{"day":5,"start":"09:00","end":"17:00"}]'::jsonb
      ))
    LOOP
      CONTINUE WHEN (v_window->>'day')::int <> EXTRACT(dow FROM v_day)::int;

      -- Wall-clock hours in the page's zone, turned into real instants.
      v_cur   := (v_day + (v_window->>'start')::time) AT TIME ZONE v_tz;
      v_w_end := (v_day + (v_window->>'end')::time)   AT TIME ZONE v_tz;

      WHILE v_cur + v_dur <= v_w_end LOOP
        v_end := v_cur + v_dur;
        IF v_cur >= p_from AND v_cur < p_to AND v_cur > now()
           AND NOT EXISTS (
             SELECT 1 FROM public.calendar_events e
             WHERE e.user_id = v_page.user_id
               AND e.start_time < v_end + v_after
               AND e.end_time   > v_cur - v_before
           )
           AND NOT EXISTS (
             SELECT 1 FROM public.booking_requests r
             WHERE r.page_id = v_page.id
               AND r.status = 'confirmed'
               AND r.proposed_start < v_end + v_after
               AND r.proposed_end   > v_cur - v_before
           )
        THEN
          slot_start := v_cur;
          slot_end   := v_end;
          RETURN NEXT;
        END IF;
        v_cur := v_cur + v_step;
      END LOOP;
    END LOOP;
    v_day := v_day + 1;
  END LOOP;
END;
$fn$;

REVOKE ALL ON FUNCTION public.get_booking_slots(text, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_booking_slots(text, timestamptz, timestamptz)
  TO anon, authenticated, service_role;

-- 3. Saving a booking enforces the same rule. Everything else in the function is as it was.
CREATE OR REPLACE FUNCTION public.confirm_booking(
  p_page_id UUID,
  p_start   TIMESTAMPTZ,
  p_end     TIMESTAMPTZ,
  p_name    TEXT,
  p_email   TEXT,
  p_notes   TEXT DEFAULT NULL
)
RETURNS public.booking_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $fn$
DECLARE
  v_page    public.booking_pages;
  v_event   UUID;
  v_request public.booking_requests;
BEGIN
  IF p_name IS NULL OR btrim(p_name) = '' THEN RAISE EXCEPTION 'invalid_name'; END IF;
  IF p_email IS NULL OR btrim(p_email) = '' THEN RAISE EXCEPTION 'invalid_email'; END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_end <= p_start THEN RAISE EXCEPTION 'invalid_slot'; END IF;

  SELECT * INTO v_page FROM public.booking_pages WHERE id = p_page_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'page_not_found'; END IF;
  IF NOT v_page.is_active THEN RAISE EXCEPTION 'page_inactive'; END IF;

  -- One booking at a time per page, so two visitors cannot both pass the check below.
  PERFORM pg_advisory_xact_lock(hashtext('booking_page:' || p_page_id::text));

  -- PR-032: the time must be one the page offers right now (inside its hours,
  -- in the future, clear of the owner's events and earlier bookings).
  IF NOT EXISTS (
    SELECT 1
    FROM public.get_booking_slots(v_page.slug, p_start, p_start + interval '1 second') s
    WHERE s.slot_start = p_start AND s.slot_end = p_end
  ) THEN
    RAISE EXCEPTION 'slot_taken';
  END IF;

  -- Claim the slot; the partial unique index still enforces no double-book.
  BEGIN
    INSERT INTO public.booking_requests
      (page_id, booker_name, booker_email, booker_notes, proposed_start, proposed_end, status)
    VALUES
      (p_page_id, btrim(p_name), btrim(p_email), p_notes, p_start, p_end, 'confirmed')
    RETURNING * INTO v_request;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'slot_taken';
  END;

  -- Create the organiser's calendar event (definer bypasses owner RLS safely).
  -- Correct columns only: event_type (not `type`), no `date` column exists.
  INSERT INTO public.calendar_events
    (user_id, title, description, start_time, end_time, color, event_type, all_day)
  VALUES
    (v_page.user_id, btrim(p_name) || ' — ' || v_page.title, COALESCE(p_notes, ''),
     p_start, p_end, 'bg-rose-500', 'meet', false)
  RETURNING id INTO v_event;

  UPDATE public.booking_requests SET event_id = v_event WHERE id = v_request.id
  RETURNING * INTO v_request;

  RETURN v_request;
END;
$fn$;

GRANT EXECUTE ON FUNCTION public.confirm_booking(UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT)
  TO anon, authenticated, service_role;

-- Undo: re-run migration 20260618003713_calendar_booking_confirm_rpc.sql to restore the
-- previous confirm_booking, then
--   DROP FUNCTION public.get_booking_slots(text, timestamptz, timestamptz);
--   DROP FUNCTION public.booking_page_timezone(text);
-- The time zone backfill has no undo: 'local' was a placeholder that nothing read.
