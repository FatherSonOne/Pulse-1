-- Migration: 20261224000000_pr155_user_vendor_keys.sql
-- PR-155 — Move AssemblyAI and ElevenLabs keys out of the browser.
--
-- Before this, Settings > Developer Tools kept both keys in localStorage
-- (`assemblyai_api_key`, `elevenlabs_api_key`) and the browser sent them
-- straight to the vendors. Now each user's key lives in Supabase Vault and
-- only the `vendor-proxy` edge function (service role) can read it back.
--
-- Mirrors 20260511000001_user_openai_keys.sql, with one deliberate
-- difference: there is NO browser-callable read. The plaintext never
-- returns to the client; read_user_vendor_key_for() is granted to
-- service_role only.
--
-- Additive: new table, one policy and three functions.

BEGIN;

CREATE TABLE IF NOT EXISTS public.user_vendor_keys (
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  vendor           text NOT NULL CHECK (vendor IN ('assemblyai', 'elevenlabs')),
  vault_secret_id  uuid NOT NULL,
  key_hint         text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, vendor)
);

ALTER TABLE public.user_vendor_keys ENABLE ROW LEVEL SECURITY;

-- The browser may see which vendors have a key and the hint, nothing more.
-- Writes go only through the SECURITY DEFINER functions below.
CREATE POLICY user_vendor_keys_select ON public.user_vendor_keys
  FOR SELECT TO authenticated USING (user_id = auth.uid());

REVOKE ALL ON public.user_vendor_keys FROM PUBLIC, anon, authenticated;
GRANT SELECT (user_id, vendor, key_hint, updated_at) ON public.user_vendor_keys TO authenticated;

CREATE OR REPLACE FUNCTION public.save_user_vendor_key(p_vendor text, p_key text, p_hint text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_existing  uuid;
  v_secret_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'unauthenticated' USING ERRCODE = '42501';
  END IF;
  IF p_vendor IS NULL OR p_vendor NOT IN ('assemblyai', 'elevenlabs') THEN
    RAISE EXCEPTION 'invalid_vendor' USING ERRCODE = '22023';
  END IF;
  IF p_key IS NULL OR length(p_key) < 16 OR length(p_key) > 512 THEN
    RAISE EXCEPTION 'invalid_key' USING ERRCODE = '22023';
  END IF;
  IF p_hint IS NULL OR length(p_hint) < 4 OR length(p_hint) > 32 THEN
    RAISE EXCEPTION 'invalid_hint' USING ERRCODE = '22023';
  END IF;

  SELECT vault_secret_id INTO v_existing
  FROM public.user_vendor_keys
  WHERE user_id = v_uid AND vendor = p_vendor;

  IF v_existing IS NOT NULL THEN
    PERFORM vault.update_secret(v_existing, p_key);
    UPDATE public.user_vendor_keys
       SET key_hint = p_hint, updated_at = now()
     WHERE user_id = v_uid AND vendor = p_vendor;
  ELSE
    v_secret_id := vault.create_secret(
      p_key,
      p_vendor || '_key_' || v_uid::text,
      'BYO ' || p_vendor || ' key for user ' || v_uid::text
    );
    INSERT INTO public.user_vendor_keys (user_id, vendor, vault_secret_id, key_hint)
    VALUES (v_uid, p_vendor, v_secret_id, p_hint);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_user_vendor_key(p_vendor text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_secret_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'unauthenticated' USING ERRCODE = '42501';
  END IF;

  SELECT vault_secret_id INTO v_secret_id
  FROM public.user_vendor_keys
  WHERE user_id = v_uid AND vendor = p_vendor;

  DELETE FROM public.user_vendor_keys WHERE user_id = v_uid AND vendor = p_vendor;

  IF v_secret_id IS NOT NULL THEN
    DELETE FROM vault.secrets WHERE id = v_secret_id;
  END IF;
END;
$$;

-- Server-only read, used by the vendor-proxy edge function.
CREATE OR REPLACE FUNCTION public.read_user_vendor_key_for(p_user_id uuid, p_vendor text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
DECLARE
  v_secret_id uuid;
  v_key       text;
BEGIN
  SELECT vault_secret_id INTO v_secret_id
  FROM public.user_vendor_keys
  WHERE user_id = p_user_id AND vendor = p_vendor;

  IF v_secret_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT decrypted_secret INTO v_key
  FROM vault.decrypted_secrets
  WHERE id = v_secret_id
  LIMIT 1;

  RETURN v_key;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.save_user_vendor_key(text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.delete_user_vendor_key(text)           FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.read_user_vendor_key_for(uuid, text)   FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.save_user_vendor_key(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_user_vendor_key(text)           TO authenticated;
GRANT EXECUTE ON FUNCTION public.read_user_vendor_key_for(uuid, text)   TO service_role;

COMMENT ON TABLE public.user_vendor_keys IS
  'PR-155: per-user AssemblyAI / ElevenLabs key metadata. The key itself is in vault.secrets and is read only by the vendor-proxy edge function.';

COMMIT;
