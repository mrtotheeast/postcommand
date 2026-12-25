-- dar-pdfs: who may read (and so sign a URL for) a DAR PDF.
--
-- This rule already exists in production as "dar pdf readers" (created
-- outside migrations, confirmed 2026-12-25). This file records it so the repo
-- matches production; running it recreates the same single rule.
--
-- A signed-in user may read a file in dar-pdfs only when they can already see
-- the DAR row that points at it (the EXISTS runs under the dar table's own
-- row-level security). dar.pdf_url holds either a storage path (new
-- generate-dar-pdf) or an older public URL from getPublicUrl, which has no
-- query string; both are matched against storage.objects.name.

drop policy if exists "dar pdf readers can read their reports" on storage.objects;
drop policy if exists "dar pdf readers" on storage.objects;

create policy "dar pdf readers"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'dar-pdfs'
  and exists (
    select 1
    from public.dar d
    where d.pdf_url = storage.objects.name
       or split_part(d.pdf_url, '/object/public/dar-pdfs/', 2) = storage.objects.name
  )
);
