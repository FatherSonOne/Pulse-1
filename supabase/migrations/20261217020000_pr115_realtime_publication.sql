-- ============================================================
-- PR-115 (platform review): put every table the client listens to in the
-- supabase_realtime publication.
--
-- The app opens postgres_changes subscriptions on 39 public tables; 25 of
-- them were never added to the publication, so those subscriptions
-- connected and never delivered (confirmed live 2026-11-19: a decision and
-- 6 tasks created by one account reached the other only after a reload).
--
-- Realtime applies each table's SELECT policies per subscriber, so a change
-- reaches only people who can already read that row through the API.
-- All 39 tables have RLS enabled and a SELECT policy (checked live
-- 2026-12-17). DELETE events carry only the primary key.
--
-- Idempotent: tables already in the publication are skipped, so this file
-- also records the 14 that were added out of band.
-- Guard test: src/services/__tests__/realtimePublicationGuard.test.ts
-- ROLLBACK:   ALTER PUBLICATION supabase_realtime DROP TABLE public.<name>;
-- ============================================================

DO $$
DECLARE
  t text;
  wanted text[] := ARRAY[
    -- added by this migration (were missing live)
    'activity_logs', 'ai_messages', 'cached_emails', 'calendar_events',
    'chat_messages', 'contacts', 'decision_activity', 'decision_votes',
    'decisions', 'event_comments', 'extracted_tasks', 'meetings',
    'messages',
    'outcome_blockers', 'pulse_notes', 'quick_vox_status', 'security_alerts',
    'task_activity', 'unified_messages', 'user_profiles',
    'video_vox_conversation_members', 'video_vox_messages',
    'video_vox_reactions', 'workspace_members', 'workspace_outcomes',
    -- already published live (recorded here so the repo matches)
    'broadcasts', 'channel_messages', 'event_rsvp', 'message_reads',
    'pulse_conversations', 'pulse_message_reactions', 'pulse_messages',
    'quick_vox_messages', 'slack_channel_messages', 'slack_channel_threads',
    'team_vox_messages', 'thread_reminders', 'thread_tags', 'user_locations',
    'vox_notes', 'voxer_recordings'
  ];
BEGIN
  FOREACH t IN ARRAY wanted LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE NOTICE 'PR-115: skipping %, table does not exist', t;
      CONTINUE;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
