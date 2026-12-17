-- ============================================================
-- PR-151 (platform review): RSVP reads failed for every signed-in user.
-- rsvp_read_own / rsvp_update_own read the caller's email with
--   (SELECT email FROM auth.users WHERE id = auth.uid())
-- but `authenticated` has no SELECT on auth.users, so every SELECT on
-- event_rsvp errored 403 / 42501 (found live 2026-12-17). The caller's
-- email is in the JWT, so read it from there. Same rule otherwise.
-- ROLLBACK: ALTER POLICY back to the auth.users subquery (not recommended).
-- ============================================================

ALTER POLICY rsvp_read_own ON public.event_rsvp
  USING ((user_id = (auth.uid())::text) OR (email = (auth.jwt() ->> 'email')));

ALTER POLICY rsvp_update_own ON public.event_rsvp
  USING ((user_id = (auth.uid())::text) OR (email = (auth.jwt() ->> 'email')))
  WITH CHECK ((user_id = (auth.uid())::text) OR (email = (auth.jwt() ->> 'email')));
