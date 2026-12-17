-- PR-009 Phase 5: retire the legacy public.tasks table (applied live 2026-12-17 by Frankie).
-- Reversible: ALTER TABLE public.tasks_legacy_2026 RENAME TO tasks; and swap the name back in delete_user_account.
-- All 20 rows belonged to a placeholder user no one could see; no src/ code reads public.tasks (legacyTasksTableGuard.test.ts).

DO $$
DECLARE def text;
BEGIN
  IF to_regclass('public.pulse_users') IS NULL OR to_regclass('public.extracted_tasks') IS NULL THEN
    RAISE EXCEPTION 'WRONG PROJECT: open pulse-chat (ucaeuszgoihoyrvhewxk) and run this there.';
  END IF;
  IF to_regclass('public.tasks') IS NULL THEN
    RAISE EXCEPTION 'STOP: public.tasks is already gone or renamed; tell Claude.';
  END IF;
  IF (SELECT count(*) FROM public.tasks WHERE user_id <> '00000000-0000-0000-0000-000000000001') > 0 THEN
    RAISE EXCEPTION 'STOP: public.tasks has rows from a real user; tell Claude before applying.';
  END IF;

  -- Retire the legacy table by renaming it (reversible: rename it back).
  ALTER TABLE public.tasks RENAME TO tasks_legacy_2026;

  -- delete_user_account still deletes from the legacy table by name; point it at the new name.
  SELECT pg_get_functiondef(p.oid) INTO def
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'delete_user_account';
  IF position('DELETE FROM tasks                   WHERE' in def) = 0 THEN
    RAISE EXCEPTION 'STOP: delete_user_account no longer has the expected tasks line; tell Claude.';
  END IF;
  EXECUTE replace(def, 'DELETE FROM tasks                   WHERE', 'DELETE FROM tasks_legacy_2026        WHERE');
END $$;
