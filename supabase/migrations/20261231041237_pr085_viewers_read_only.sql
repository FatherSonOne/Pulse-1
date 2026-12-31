-- PR-085: viewers are read-only on shared workspace content.
--
-- Before: the INSERT / UPDATE / DELETE policies of 26 shared tables asked
-- user_has_workspace_access(workspace_id), which is the READ permission
-- ('workspace.read'). The viewer role holds it, so a viewer could add, edit and
-- delete tasks, decisions, notes, voice channels and CRM rows.
--
-- Decided by Frankie 2026-12-30: viewers read only, on all 26 tables.
--
-- After: write policies ask user_can_write_workspace(workspace_id), which is the
-- 'workspace.use' permission. Owners, admins and members hold it; viewers do not.
-- SELECT policies are not touched. Policies are altered in place, never dropped.
-- A policy FOR ALL also governs reads, so it is left alone and reported.
-- Idempotent. Undo notes are at the end of this file.

CREATE OR REPLACE FUNCTION public.user_can_write_workspace(ws_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_catalog'
AS $function$
  SELECT public.user_has_permission(ws_id, 'workspace.use')
$function$;

GRANT EXECUTE ON FUNCTION public.user_can_write_workspace(uuid) TO anon, authenticated, service_role;

DO $$
DECLARE
  p record;
  stmt text;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname, cmd, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND cmd IN ('INSERT', 'UPDATE', 'DELETE')
      AND (coalesce(qual, '') || coalesce(with_check, '')) LIKE '%user_has_workspace_access(%'
    ORDER BY tablename, policyname
  LOOP
    stmt := format('ALTER POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename);
    IF p.qual IS NOT NULL THEN
      stmt := stmt || ' USING (' || replace(p.qual, 'user_has_workspace_access(', 'user_can_write_workspace(') || ')';
    END IF;
    IF p.with_check IS NOT NULL THEN
      stmt := stmt || ' WITH CHECK (' || replace(p.with_check, 'user_has_workspace_access(', 'user_can_write_workspace(') || ')';
    END IF;
    EXECUTE stmt;
  END LOOP;

  FOR p IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND cmd = 'ALL'
      AND (coalesce(qual, '') || coalesce(with_check, '')) LIKE '%user_has_workspace_access(%'
  LOOP
    RAISE NOTICE 'PR-085: left unchanged (FOR ALL also governs reads): %.%', p.tablename, p.policyname;
  END LOOP;
END $$;

-- Undo: run the same loop with the two function names swapped in replace()
-- (no policy used user_can_write_workspace before this migration), then
--   DROP FUNCTION public.user_can_write_workspace(uuid);
