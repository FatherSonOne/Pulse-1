-- PR-111, PR-106, PR-150: three database rules that allowed more than the app intends.
-- Approved by Frankie 2026-12-31 ("Tighten all three").
--
-- 1. PR-111 pulse_messages: the update policy let the recipient change any
--    column of a message sent to them. Now only the sender can update. Read
--    state is unaffected: recipients mark messages read through the
--    mark_messages_read() function, which runs with its own rights. The app's
--    only direct updates (edit, soft delete) already filter on sender_id.
ALTER POLICY "Users can update their sent messages" ON public.pulse_messages
  USING (sender_id = auth.uid())
  WITH CHECK (sender_id = auth.uid());

-- 2. PR-106 booking_requests: anyone could insert rows directly (WITH CHECK
--    true), skipping the free-time check. Bookings are made by confirm_booking(),
--    which runs with its own rights, so no client needs this policy.
DROP POLICY IF EXISTS booking_requests_public_insert ON public.booking_requests;

-- 3. PR-150 crm_integrations: the FOR ALL workspace policy let every member,
--    viewers included, read and change api_key / access_token / refresh_token /
--    webhook_secret. Now only the person who connected the CRM can, through the
--    four existing "Users can ... own integrations" policies (user_id = auth.uid()).
--    The app's insert does not send user_id, so the column now defaults to the
--    signed-in user; without that the owner policies would refuse every insert.
--    user_id pointed at the legacy public.users table, which holds only 1 of
--    the 8 real accounts, so recording the owner failed for almost everyone.
--    It now points at auth.users (the table has 0 rows, so no data is touched).
ALTER TABLE public.crm_integrations DROP CONSTRAINT IF EXISTS crm_integrations_user_id_fkey;
ALTER TABLE public.crm_integrations
  ADD CONSTRAINT crm_integrations_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.crm_integrations ALTER COLUMN user_id SET DEFAULT auth.uid();
DROP POLICY IF EXISTS crm_integrations_workspace_all ON public.crm_integrations;

-- Undo:
--   ALTER POLICY "Users can update their sent messages" ON public.pulse_messages
--     USING ((sender_id = auth.uid()) OR (recipient_id = auth.uid())) WITH CHECK (true);
--   CREATE POLICY booking_requests_public_insert ON public.booking_requests FOR INSERT WITH CHECK (true);
--   CREATE POLICY crm_integrations_workspace_all ON public.crm_integrations FOR ALL
--     USING (user_has_workspace_access(workspace_id)) WITH CHECK (user_has_workspace_access(workspace_id));
--   ALTER TABLE public.crm_integrations ALTER COLUMN user_id DROP DEFAULT;
--   ALTER TABLE public.crm_integrations DROP CONSTRAINT crm_integrations_user_id_fkey;
--   ALTER TABLE public.crm_integrations ADD CONSTRAINT crm_integrations_user_id_fkey
--     FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
