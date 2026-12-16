-- Per-user broadcast likes so the Pulse Radio heart persists + survives reload
-- (was component-state-only). author_id/getUserId resolve to auth.uid(), so the
-- like user_id is auth.uid() and RLS keys cleanly off it.
create table if not exists public.broadcast_likes (
  broadcast_id uuid not null references public.broadcasts(id) on delete cascade,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (broadcast_id, user_id)
);

alter table public.broadcast_likes enable row level security;

-- The UI only needs the current user's own like state (a toggle, not an
-- aggregate count), so scope reads to the owner — no cross-user leakage.
drop policy if exists broadcast_likes_select on public.broadcast_likes;
create policy broadcast_likes_select on public.broadcast_likes
  for select using (user_id = auth.uid());

drop policy if exists broadcast_likes_insert on public.broadcast_likes;
create policy broadcast_likes_insert on public.broadcast_likes
  for insert with check (user_id = auth.uid());

drop policy if exists broadcast_likes_delete on public.broadcast_likes;
create policy broadcast_likes_delete on public.broadcast_likes
  for delete using (user_id = auth.uid());