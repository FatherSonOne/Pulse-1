-- Channels realtime: the TeamVoxMode feed subscribes to team_vox_messages
-- changes, but the table was not in the supabase_realtime publication, so no
-- events were delivered. Add it (additive, reversible; RLS still gates delivery
-- so users only receive events for channels they can see).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'team_vox_messages'
  ) then
    alter publication supabase_realtime add table public.team_vox_messages;
  end if;
end $$;