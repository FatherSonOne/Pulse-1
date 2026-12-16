SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS import_source text,
  ADD COLUMN IF NOT EXISTS import_label  text[];

CREATE INDEX IF NOT EXISTS idx_contacts_import_source
  ON public.contacts (import_source)
  WHERE import_source IS NOT NULL;

COMMENT ON COLUMN public.contacts.import_source IS
  'Provenance of the row. Phase A: schema-only; populated on write by importSelectedLabels() and importSelectedContacts(). Legacy rows intentionally NULL.';

COMMENT ON COLUMN public.contacts.import_label IS
  'Bare contactGroups ID (Google) or Outlook category string. Array because a People row can belong to multiple groups. NULL for non-imported rows.';