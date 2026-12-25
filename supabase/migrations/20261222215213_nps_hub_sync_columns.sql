alter table public.credential add column if not exists source text, add column if not exists external_id text, add column if not exists verification_url text;
alter table public.client add column if not exists source text, add column if not exists external_id text;
alter table public.client_contact add column if not exists source text, add column if not exists external_id text;
create unique index if not exists credential_source_external_uidx on public.credential (company_id, source, external_id) where external_id is not null;
create unique index if not exists client_source_external_uidx on public.client (company_id, source, external_id) where external_id is not null;
create unique index if not exists client_contact_source_external_uidx on public.client_contact (company_id, source, external_id) where external_id is not null;;
