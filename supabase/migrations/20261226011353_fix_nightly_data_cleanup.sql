-- ============================================================
-- The nightly cron job `daily-data-cleanup` (02:00 UTC) failed on every run
-- since 2026-02-08, so activity_logs older than 90 days were never deleted.
-- execute_data_cleanup() wrote its data_cleanup_logs row without user_id and
-- retention_days (both NOT NULL), and with cleanup_type 'activity_logs', which
-- valid_cleanup_type rejected. Any of the three rolled back the whole run.
--
-- Now: one log row per user whose activity was deleted, so the existing
-- "own rows only" SELECT policies still apply. Nights with nothing to delete
-- write no row; cron.job_run_details records that the run succeeded.
-- ============================================================

ALTER TABLE public.data_cleanup_logs
  DROP CONSTRAINT IF EXISTS valid_cleanup_type,
  ADD CONSTRAINT valid_cleanup_type
    CHECK (cleanup_type IN ('emails', 'calendar', 'contacts', 'messages', 'activity_logs'));

CREATE OR REPLACE FUNCTION public.execute_data_cleanup()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  activity_retention_days CONSTANT INT := 90;
BEGIN
  WITH deleted AS (
    DELETE FROM public.activity_logs
    WHERE created_at < NOW() - make_interval(days => activity_retention_days)
    RETURNING user_id
  )
  INSERT INTO public.data_cleanup_logs (
    user_id, cleanup_type, items_deleted, retention_days, status
  )
  SELECT user_id, 'activity_logs', COUNT(*), activity_retention_days, 'completed'
  FROM deleted
  GROUP BY user_id;

  -- Add more cleanup operations as needed
  -- DELETE FROM public.security_alerts WHERE created_at < NOW() - INTERVAL '180 days';
END;
$function$;
