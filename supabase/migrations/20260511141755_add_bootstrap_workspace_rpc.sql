CREATE OR REPLACE FUNCTION public.bootstrap_workspace(
  p_name        text,
  p_slug        text,
  p_description text DEFAULT NULL,
  p_plan        text DEFAULT 'free',
  p_id          uuid DEFAULT gen_random_uuid()
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  INSERT INTO public.workspaces (id, name, slug, description, owner_id, plan)
  VALUES (p_id, p_name, p_slug, p_description, v_user_id, p_plan);

  INSERT INTO public.workspace_members (workspace_id, user_id, role)
  VALUES (p_id, v_user_id, 'owner');

  RETURN p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_workspace(text, text, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bootstrap_workspace(text, text, text, text, uuid) TO authenticated;
