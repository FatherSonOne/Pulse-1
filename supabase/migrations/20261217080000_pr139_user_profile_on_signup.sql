-- ============================================================
-- PR-139 (platform review): every account gets a user_profiles row.
--
-- New Conversation search (search_users RPC, pulseService.getAllUsers) reads
-- user_profiles WHERE is_public, but the only writer was the Save button in
-- Settings > My Account. A teammate who never pressed Save could not be found
-- for a direct message (confirmed live 2026-11-19; 5 of 8 accounts had no
-- row on 2026-12-17).
--
-- Adds ensure_user_profile_for_auth(uid): inserts a row (display_name and
-- full_name from the sign-up metadata, falling back to the email's local
-- part; handle left NULL; is_public uses the table default, true, which is
-- what Save writes today). ON CONFLICT DO NOTHING, so an existing profile
-- is never touched. A new best-effort AFTER INSERT trigger on auth.users
-- calls it (skipping Pulse shadow rows, like bootstrap_pulse_user_on_auth_insert),
-- and the existing accounts are back-filled.
-- ROLLBACK: DROP TRIGGER ensure_user_profile_on_auth_insert ON auth.users;
--           DROP FUNCTION public.ensure_user_profile_on_auth_insert();
--           DROP FUNCTION public.ensure_user_profile_for_auth(uuid);
-- ============================================================

CREATE OR REPLACE FUNCTION public.ensure_user_profile_for_auth(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  u auth.users%ROWTYPE;
  v_name text;
BEGIN
  SELECT * INTO u FROM auth.users WHERE id = p_user_id;
  IF NOT FOUND OR u.raw_user_meta_data->>'pulse_shadow' = 'true' THEN
    RETURN;
  END IF;
  v_name := coalesce(
    nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
    nullif(btrim(u.raw_user_meta_data->>'name'), ''),
    nullif(split_part(u.email, '@', 1), '')
  );
  INSERT INTO public.user_profiles (id, display_name, full_name, avatar_url)
  VALUES (u.id, v_name, v_name, nullif(u.raw_user_meta_data->>'avatar_url', ''))
  ON CONFLICT (id) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_user_profile_for_auth(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ensure_user_profile_on_auth_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  BEGIN
    PERFORM public.ensure_user_profile_for_auth(NEW.id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'ensure_user_profile_on_auth_insert failed for %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_user_profile_on_auth_insert() FROM PUBLIC, anon, authenticated;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'ensure_user_profile_on_auth_insert'
                 AND tgrelid = 'auth.users'::regclass) THEN
    CREATE TRIGGER ensure_user_profile_on_auth_insert
      AFTER INSERT ON auth.users
      FOR EACH ROW EXECUTE FUNCTION public.ensure_user_profile_on_auth_insert();
  END IF;
END $$;

-- Back-fill existing accounts.
SELECT public.ensure_user_profile_for_auth(u.id)
FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = u.id);
