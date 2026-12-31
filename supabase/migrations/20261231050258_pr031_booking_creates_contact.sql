-- PR-031: a public booking adds the visitor to the page owner's contacts.
--
-- Before: confirm_booking() saved the booking and the owner's calendar event
-- only. The visitor never became a contact. (The owner email half of PR-031 is
-- in the book-slot edge function.)
--
-- Approved by Frankie 2026-12-31 ("Contact and owner email").
--
-- Only confirm_booking changes, and only by the block marked PR-031. The rest
-- of the function is exactly as migration 20261231044626 left it.
-- contacts.source has a check (local, google, vision, microsoft), so the row is
-- stored as source 'local' with platform 'booking' and external_id = the email
-- in lower case, which the unique index (user_id, platform, external_id) keeps
-- to one row per visitor.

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

  -- PR-031: the visitor becomes a contact of the page owner. An existing
  -- contact with the same email is left untouched. Contacts are per person
  -- (no workspace column), so this lands in the owner's own list. A problem
  -- here must never undo a booking that is already saved.
  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM public.contacts c
      WHERE c.user_id = v_page.user_id
        AND lower(btrim(c.email)) = lower(btrim(p_email))
    ) THEN
      INSERT INTO public.contacts (user_id, name, email, source, platform, external_id, notes)
      VALUES (v_page.user_id, btrim(p_name), btrim(p_email), 'local', 'booking',
              lower(btrim(p_email)), 'Added from booking page: ' || v_page.title)
      ON CONFLICT (user_id, platform, external_id) DO NOTHING;
    END IF;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'confirm_booking: contact step skipped: %', SQLERRM;
  END;

  RETURN v_request;
END;
$fn$;

GRANT EXECUTE ON FUNCTION public.confirm_booking(UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT)
  TO anon, authenticated, service_role;

-- Undo: re-run the confirm_booking statement from migration 20261231044626.
-- Contacts already added stay; find them with platform = 'booking'.
