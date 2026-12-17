-- Applied live on pulse-chat on 2026-12-17 through the SQL Editor (after a
-- rolled-back dry run). Not yet recorded in supabase_migrations.schema_migrations.
--
-- PR-104: teammates can read events on a shared team calendar.
-- Also fixes a live bug: reading team_calendars as any signed-in user fails
-- with "infinite recursion detected in policy" because team_calendars_read
-- and team_cal_members_read query each other. Membership checks move into
-- two SECURITY DEFINER helpers that bypass RLS, which breaks the loop.
--
-- Scope (read-only sharing): members of a team calendar can READ events
-- whose team_calendar_id is that calendar. Only the event's owner can
-- create, change or delete it (calendar_events_owner_all is unchanged).
-- Members can now see who else is on a calendar they belong to.
--
-- Safe to run more than once.


-- Guard: stop if this is not the pulse-chat project (ucaeuszgoihoyrvhewxk).
DO $$ BEGIN
  IF to_regclass('public.team_calendar_members') IS NULL
     OR to_regclass('public.pulse_users') IS NULL THEN
    RAISE EXCEPTION 'WRONG PROJECT: open the pulse-chat project (ucaeuszgoihoyrvhewxk) in Supabase and run this there.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.pulse_is_team_calendar_member(p_calendar uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.team_calendar_members m
    WHERE m.calendar_id = p_calendar AND m.user_id = auth.uid()::text
  );
$$;

CREATE OR REPLACE FUNCTION public.pulse_is_team_calendar_creator(p_calendar uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.team_calendars tc
    WHERE tc.id = p_calendar AND tc.created_by = auth.uid()::text
  );
$$;

REVOKE ALL ON FUNCTION public.pulse_is_team_calendar_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pulse_is_team_calendar_creator(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pulse_is_team_calendar_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pulse_is_team_calendar_creator(uuid) TO authenticated;

-- team_calendars: same rule as before, without the recursive subquery.
DROP POLICY IF EXISTS "team_calendars_read" ON public.team_calendars;
CREATE POLICY "team_calendars_read" ON public.team_calendars
  FOR SELECT USING (
    is_public = true
    OR created_by = auth.uid()::text
    OR public.pulse_is_team_calendar_member(id)
  );

-- team_calendar_members: was "my own row, or I created the calendar".
-- Now also "I am a member of that calendar", so members see each other.
DROP POLICY IF EXISTS "team_cal_members_read" ON public.team_calendar_members;
CREATE POLICY "team_cal_members_read" ON public.team_calendar_members
  FOR SELECT USING (
    user_id = auth.uid()::text
    OR public.pulse_is_team_calendar_creator(calendar_id)
    OR public.pulse_is_team_calendar_member(calendar_id)
  );

-- Same rules as before for adding and removing members, via the helper.
DROP POLICY IF EXISTS "team_cal_members_insert" ON public.team_calendar_members;
CREATE POLICY "team_cal_members_insert" ON public.team_calendar_members
  FOR INSERT WITH CHECK (public.pulse_is_team_calendar_creator(calendar_id));

DROP POLICY IF EXISTS "team_cal_members_delete" ON public.team_calendar_members;
CREATE POLICY "team_cal_members_delete" ON public.team_calendar_members
  FOR DELETE USING (
    user_id = auth.uid()::text
    OR public.pulse_is_team_calendar_creator(calendar_id)
  );

-- calendar_events: new read-only policy for members of the event's team
-- calendar. The existing calendar_events_owner_all policy is not touched.
DROP POLICY IF EXISTS "calendar_events_team_read" ON public.calendar_events;
CREATE POLICY "calendar_events_team_read" ON public.calendar_events
  FOR SELECT USING (
    team_calendar_id IS NOT NULL
    AND public.pulse_is_team_calendar_member(team_calendar_id)
  );

