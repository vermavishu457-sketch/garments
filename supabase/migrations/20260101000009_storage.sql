-- =============================================================================
-- 0009 · Storage buckets and policies
--
--   media           PUBLIC   product photos/videos, page-builder media
--   quote-files     PRIVATE  buyer uploads: logos, designs, tech packs
--   payment-proofs  PRIVATE  bank-transfer screenshots
--   documents       PRIVATE  quote PDFs, invoices, LR copies, e-way bills
--   returns         PRIVATE  return / defect-claim photos
--
-- Uploads to private buckets are done by server routes (service role) after
-- type / size / magic-byte validation; customers receive short-lived signed URLs.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('media', 'media', true, 52428800,
    array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/svg+xml', 'video/mp4', 'video/webm', 'application/pdf']),
  ('quote-files', 'quote-files', false, 20971520,
    array['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'image/svg+xml', 'application/postscript', 'application/zip']),
  ('payment-proofs', 'payment-proofs', false, 5242880,
    array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('documents', 'documents', false, 20971520,
    array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
  ('returns', 'returns', false, 10485760,
    array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "media: public read" on storage.objects
  for select using (bucket_id = 'media');

create policy "media: staff insert" on storage.objects
  for insert with check (bucket_id = 'media' and public.is_staff());
create policy "media: staff update" on storage.objects
  for update using (bucket_id = 'media' and public.is_staff())
  with check (bucket_id = 'media' and public.is_staff());
create policy "media: staff delete" on storage.objects
  for delete using (bucket_id = 'media' and public.is_staff());

create policy "private buckets: staff read" on storage.objects
  for select using (
    bucket_id in ('quote-files', 'payment-proofs', 'documents', 'returns') and public.is_staff()
  );
create policy "private buckets: staff write" on storage.objects
  for insert with check (
    bucket_id in ('quote-files', 'payment-proofs', 'documents', 'returns') and public.is_staff()
  );
create policy "private buckets: staff delete" on storage.objects
  for delete using (
    bucket_id in ('quote-files', 'payment-proofs', 'documents', 'returns') and public.is_staff()
  );
