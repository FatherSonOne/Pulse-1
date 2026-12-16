ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS avatar_url text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('contact-avatars', 'contact-avatars', true, 2097152,
        ARRAY['image/png','image/jpeg','image/gif','image/webp'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS public_read_contact_avatars ON storage.objects;
CREATE POLICY public_read_contact_avatars ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'contact-avatars');

DROP POLICY IF EXISTS users_manage_own_contact_avatars ON storage.objects;
CREATE POLICY users_manage_own_contact_avatars ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'contact-avatars' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'contact-avatars' AND (storage.foldername(name))[1] = auth.uid()::text);