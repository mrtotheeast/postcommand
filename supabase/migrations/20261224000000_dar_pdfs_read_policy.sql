-- dar-pdfs: who may read (and so sign a URL for) a DAR PDF.
--
-- A signed-in user may read a file in dar-pdfs only when they can already see
-- the DAR row that points at it. The EXISTS below runs as the calling user, so
-- the dar table's own row-level security decides; this policy adds no access
-- the user does not already have to the report itself.
--
-- dar.pdf_url holds either
--   * a path, e.g. dar_<id>_<time>.pdf              (generate-dar-pdf from now on)
--   * an older public URL, e.g.
--     https://<project>.supabase.co/storage/v1/object/public/dar-pdfs/dar_<id>_<time>.pdf
-- Both are matched against storage.objects.name.
--
-- Writes are unchanged: only generate-dar-pdf uploads, with the service role,
-- which bypasses these policies.
--
-- Apply this BEFORE switching the bucket to private; the app's PDF buttons
-- create signed URLs with the user's session and need this policy.

DROP POLICY IF EXISTS "dar pdf readers can read their reports" ON storage.objects;

CREATE POLICY "dar pdf readers can read their reports"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'dar-pdfs'
  AND EXISTS (
    SELECT 1
    FROM public.dar d
    WHERE d.pdf_url = storage.objects.name
       OR (
         position('/object/public/dar-pdfs/' in d.pdf_url) > 0
         AND split_part(split_part(split_part(d.pdf_url, '/object/public/dar-pdfs/', 2), '?', 1), '#', 1) = storage.objects.name
       )
  )
);
