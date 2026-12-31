-- PR-039: the workspace audit log records changes.
--
-- Before: workspace_audit_log had a viewer and a CSV export in Settings but 0
-- rows. The app's writer (workspaceService.writeAuditLog) has no callers, and
-- the table's insert policy is false for clients, so nothing could be written.
--
-- Approved by Frankie 2026-12-31 ("Log all of those").
--
-- After: AFTER triggers write one entry for member added / role changed /
-- removed, invite created / accepted / cancelled, workspace renamed, ownership
-- transferred, and settings changed (field names only, never values).
-- A change with no signed-in person is recorded with the all-zero actor id and
-- metadata.actor = 'system'.
-- Additive only: no existing table, policy, function or trigger is changed.
-- The audit write can never block or undo the change it describes.

CREATE OR REPLACE FUNCTION public.audit_workspace_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_ws      uuid;
  v_actor   uuid := auth.uid();
  v_action  text;
  v_target  text;
  v_meta    jsonb := '{}'::jsonb;
  v_fields  text[];
  v_quiet   text[] := ARRAY['updated_at', 'name', 'owner_id', 'onboarding_step',
                            'stripe_customer_id', 'billing_cycle_anchor', 'trial_ends_at'];
BEGIN
  BEGIN
    IF TG_TABLE_NAME = 'workspace_members' THEN
      IF TG_OP = 'INSERT' THEN
        v_ws := NEW.workspace_id; v_action := 'member.added'; v_target := NEW.user_id::text;
        v_meta := jsonb_build_object('role', NEW.role, 'invited_by', NEW.invited_by);
      ELSIF TG_OP = 'UPDATE' THEN
        IF NEW.role IS NOT DISTINCT FROM OLD.role THEN RETURN NULL; END IF;
        v_ws := NEW.workspace_id; v_action := 'member.role_changed'; v_target := NEW.user_id::text;
        v_meta := jsonb_build_object('from', OLD.role, 'to', NEW.role);
      ELSE
        v_ws := OLD.workspace_id; v_action := 'member.removed'; v_target := OLD.user_id::text;
        v_meta := jsonb_build_object('role', OLD.role);
      END IF;

    ELSIF TG_TABLE_NAME = 'workspace_invites' THEN
      IF TG_OP = 'INSERT' THEN
        v_ws := NEW.workspace_id; v_action := 'invite.created'; v_target := NEW.id::text;
        v_meta := jsonb_build_object('email', NEW.email, 'role', NEW.role);
      ELSIF TG_OP = 'UPDATE' THEN
        IF NOT (OLD.accepted_at IS NULL AND NEW.accepted_at IS NOT NULL) THEN RETURN NULL; END IF;
        v_ws := NEW.workspace_id; v_action := 'invite.accepted'; v_target := NEW.id::text;
        v_meta := jsonb_build_object('email', NEW.email, 'role', NEW.role);
      ELSE
        IF OLD.accepted_at IS NOT NULL THEN RETURN NULL; END IF;
        v_ws := OLD.workspace_id; v_action := 'invite.cancelled'; v_target := OLD.id::text;
        v_meta := jsonb_build_object('email', OLD.email, 'role', OLD.role);
      END IF;

    ELSIF TG_TABLE_NAME = 'workspaces' THEN
      v_ws := NEW.id; v_target := NEW.id::text;
      IF NEW.name IS DISTINCT FROM OLD.name THEN
        PERFORM public.audit_workspace_write(v_ws, v_actor, 'workspace.renamed', v_target,
          jsonb_build_object('from', OLD.name, 'to', NEW.name));
      END IF;
      IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
        PERFORM public.audit_workspace_write(v_ws, v_actor, 'workspace.ownership_transferred', v_target,
          jsonb_build_object('from', OLD.owner_id, 'to', NEW.owner_id));
      END IF;
      SELECT array_agg(n.key ORDER BY n.key) INTO v_fields
      FROM jsonb_each(to_jsonb(NEW)) n
      WHERE n.value IS DISTINCT FROM (to_jsonb(OLD) -> n.key)
        AND n.key <> ALL (v_quiet);
      IF v_fields IS NULL THEN RETURN NULL; END IF;
      v_action := 'workspace.settings_changed';
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));

    ELSIF TG_TABLE_NAME = 'workspace_settings' THEN
      v_ws := NEW.workspace_id; v_target := NEW.workspace_id::text;
      IF TG_OP = 'INSERT' THEN
        v_fields := ARRAY['audit_json', 'data_controls_json', 'security_json'];
      ELSE
        SELECT array_agg(n.key ORDER BY n.key) INTO v_fields
        FROM jsonb_each(to_jsonb(NEW)) n
        WHERE n.value IS DISTINCT FROM (to_jsonb(OLD) -> n.key)
          AND n.key NOT IN ('updated_at', 'workspace_id');
      END IF;
      IF v_fields IS NULL THEN RETURN NULL; END IF;
      v_action := 'workspace.settings_changed';
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields), 'table', 'workspace_settings');
    ELSE
      RETURN NULL;
    END IF;

    PERFORM public.audit_workspace_write(v_ws, v_actor, v_action, v_target, v_meta);
  EXCEPTION WHEN others THEN
    RAISE WARNING 'audit_workspace_change skipped (% on %): %', TG_OP, TG_TABLE_NAME, SQLERRM;
  END;
  RETURN NULL;
END;
$fn$;

-- The single place that writes a row. Skips a workspace that no longer exists
-- (members and invites are removed by cascade when a workspace is deleted).
CREATE OR REPLACE FUNCTION public.audit_workspace_write(
  p_workspace_id uuid, p_actor uuid, p_action text, p_target text, p_metadata jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
BEGIN
  IF p_workspace_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = p_workspace_id) THEN
    RETURN;
  END IF;
  INSERT INTO public.workspace_audit_log (workspace_id, actor_id, action, target_id, metadata)
  VALUES (
    p_workspace_id,
    COALESCE(p_actor, '00000000-0000-0000-0000-000000000000'::uuid),
    p_action,
    p_target,
    COALESCE(p_metadata, '{}'::jsonb)
      || CASE WHEN p_actor IS NULL THEN jsonb_build_object('actor', 'system') ELSE '{}'::jsonb END
  );
END;
$fn$;

-- Trigger functions cannot be called directly; the writer must not be callable by clients.
REVOKE ALL ON FUNCTION public.audit_workspace_write(uuid, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.audit_workspace_change() FROM PUBLIC, anon, authenticated;

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'audit_workspace_members' AND tgrelid = 'public.workspace_members'::regclass) THEN
    CREATE TRIGGER audit_workspace_members
      AFTER INSERT OR UPDATE OF role OR DELETE ON public.workspace_members
      FOR EACH ROW EXECUTE FUNCTION public.audit_workspace_change();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'audit_workspace_invites' AND tgrelid = 'public.workspace_invites'::regclass) THEN
    CREATE TRIGGER audit_workspace_invites
      AFTER INSERT OR UPDATE OF accepted_at OR DELETE ON public.workspace_invites
      FOR EACH ROW EXECUTE FUNCTION public.audit_workspace_change();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'audit_workspaces' AND tgrelid = 'public.workspaces'::regclass) THEN
    CREATE TRIGGER audit_workspaces
      AFTER UPDATE ON public.workspaces
      FOR EACH ROW EXECUTE FUNCTION public.audit_workspace_change();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'audit_workspace_settings' AND tgrelid = 'public.workspace_settings'::regclass) THEN
    CREATE TRIGGER audit_workspace_settings
      AFTER INSERT OR UPDATE ON public.workspace_settings
      FOR EACH ROW EXECUTE FUNCTION public.audit_workspace_change();
  END IF;
END
$do$;

-- Undo:
--   DROP TRIGGER audit_workspace_members  ON public.workspace_members;
--   DROP TRIGGER audit_workspace_invites  ON public.workspace_invites;
--   DROP TRIGGER audit_workspaces         ON public.workspaces;
--   DROP TRIGGER audit_workspace_settings ON public.workspace_settings;
--   DROP FUNCTION public.audit_workspace_change();
--   DROP FUNCTION public.audit_workspace_write(uuid, uuid, text, text, jsonb);
-- Entries already written stay in workspace_audit_log.
