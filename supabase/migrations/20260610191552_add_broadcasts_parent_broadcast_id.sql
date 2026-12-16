-- Discussion threading for Pulse Radio: a response is a broadcast that replies
-- to another. Until now responses were just "Re: <title>" broadcasts with no
-- link, so the Discussion room couldn't show them. Add a nullable self-FK;
-- top-level broadcasts leave it null, responses point at their parent.
alter table public.broadcasts
  add column if not exists parent_broadcast_id uuid
    references public.broadcasts(id) on delete cascade;

create index if not exists broadcasts_parent_broadcast_id_idx
  on public.broadcasts (parent_broadcast_id)
  where parent_broadcast_id is not null;