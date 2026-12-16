-- Temporary diagnostic table for ecosystem-inbound 401 investigation.
-- Records one row per inbound request to identify rogue/legacy callers.
-- Drop this table once the investigation is complete.

create table if not exists public.ecosystem_inbound_diagnostics (
  id           bigserial primary key,
  created_at   timestamptz not null default now(),
  source       text,
  event_id     text,
  has_auth     boolean,
  auth_prefix  text,
  has_apikey   boolean,
  has_token    boolean,
  token_prefix text,
  outcome      text,
  matched_app  text
);

create index if not exists ecosystem_inbound_diagnostics_created_at_idx
  on public.ecosystem_inbound_diagnostics (created_at desc);

comment on table public.ecosystem_inbound_diagnostics is
  'TEMPORARY — diagnostic capture for ecosystem-inbound 401 investigation. Drop after resolution.';