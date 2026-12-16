-- Followup: after the user_id-ambiguity fix, the function began returning
-- a different runtime error: "structure of query does not match function
-- result type". Cause: oauth_connected_apps.provider is varchar in this
-- project, so array_agg(distinct apps.provider) yields varchar[], which
-- doesn't match the function's declared providers text[]. Cast to text
-- inside the aggregate.

create or replace function public.get_workspace_member_connections(p_workspace_id uuid)
returns table (
  user_id          uuid,
  user_name        text,
  user_email       text,
  user_avatar_url  text,
  user_role        text,
  joined_at        timestamptz,
  providers        text[],
  app_count        integer,
  last_connected_at timestamptz
)
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_role text;
begin
  select wm.role into v_role
  from public.workspace_members wm
  where wm.workspace_id = p_workspace_id
    and wm.user_id = auth.uid();

  if v_role is null or v_role not in ('owner', 'admin') then
    raise exception 'forbidden: admin+ required';
  end if;

  return query
  select
    wm.user_id                                                              as user_id,
    coalesce(p.display_name, p.full_name, u.email::text)                    as user_name,
    u.email::text                                                           as user_email,
    p.avatar_url                                                            as user_avatar_url,
    wm.role                                                                 as user_role,
    wm.joined_at                                                            as joined_at,
    coalesce(array_agg(distinct apps.provider::text) filter (where apps.id is not null), '{}'::text[]) as providers,
    coalesce(count(apps.id) filter (where apps.is_active is true), 0)::int  as app_count,
    max(apps.last_used_at)                                                  as last_connected_at
  from public.workspace_members wm
  left join auth.users u
    on u.id = wm.user_id
  left join public.user_profiles p
    on p.id = wm.user_id
  left join public.oauth_connected_apps apps
    on apps.user_id = wm.user_id
   and apps.is_active = true
  where wm.workspace_id = p_workspace_id
  group by wm.user_id, p.display_name, p.full_name, u.email, p.avatar_url, wm.role, wm.joined_at
  order by wm.joined_at asc;
end;
$$;