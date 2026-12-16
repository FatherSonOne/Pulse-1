-- Lock backfill_slack_channel_message to service_role only (match the live ingest RPC's ACL).
-- Supabase's default schema privileges granted EXECUTE to anon+authenticated; revoke them so
-- the shadow-minting RPC is reachable ONLY via the authed server route's service-role client.
REVOKE EXECUTE ON FUNCTION public.backfill_slack_channel_message(uuid,text,text,text,boolean,text,text,text,text,text,text) FROM anon, authenticated;