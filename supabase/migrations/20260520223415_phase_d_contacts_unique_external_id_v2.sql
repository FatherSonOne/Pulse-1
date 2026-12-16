SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Backfill: legacy seed rows with empty external_id get their UUID
-- as external_id so the (user_id, platform, external_id) triple is
-- unique per row. Non-destructive; preserves all contact data.
UPDATE public.contacts
SET external_id = id::text
WHERE external_id IS NULL OR external_id = '';

-- Drop the partial index from the previous attempt (Postgres can't
-- match it for ON CONFLICT without an explicit WHERE clause in the
-- upsert, which supabase-js doesn't emit).
DROP INDEX IF EXISTS public.contacts_user_platform_external_uniq;

-- Backfill NULL platforms too -- the importer always sets one but
-- legacy rows might be NULL, and a full unique index would let
-- NULLs slip past anyway. Mark them 'legacy' for clarity.
UPDATE public.contacts
SET platform = 'legacy'
WHERE platform IS NULL;

-- Create the FULL unique index. ON CONFLICT (user_id, platform,
-- external_id) now resolves against it without predicate matching.
CREATE UNIQUE INDEX contacts_user_platform_external_uniq
  ON public.contacts (user_id, platform, external_id);

COMMENT ON INDEX public.contacts_user_platform_external_uniq IS
  'Idempotency key for contact imports. Targets the ON CONFLICT clause in googleContactsService.importSelectedContacts() and importSelectedLabels(). Full index (not partial) so supabase-js ON CONFLICT inference works without an explicit WHERE in the upsert call. Legacy rows backfilled in this same migration.';