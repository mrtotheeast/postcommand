alter table public.training_course add column if not exists source text not null default 'manual' check (source in ('ai','manual','upload'));
alter table public.training_course add column if not exists ai_drafted boolean not null default false;
alter table public.training_course add column if not exists ai_reviewed_at timestamptz;
alter table public.training_course add column if not exists deck_path text;
alter table public.training_course add column if not exists video_path text;
alter table public.training_course add column if not exists video_url text;
alter table public.training_course add column if not exists notes text;
alter table public.training_course add column if not exists updated_at timestamptz default now();

create table if not exists public.training_slide (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company(id) on delete cascade,
  course_id uuid not null references public.training_course(id) on delete cascade,
  position integer not null,
  title text not null default '',
  body text not null default '',
  image_path text,
  video_path text,
  video_url text,
  speaker_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (course_id, position) deferrable initially deferred
);

create index if not exists training_slide_course_idx on public.training_slide (course_id, position);

alter table public.training_slide enable row level security;

create policy training_slide_select_v2 on public.training_slide for select to authenticated
  using (company_id = (select auth_company_id()) and not (select is_client()));

create policy training_slide_write_v2 on public.training_slide for all to authenticated
  using (company_id = (select auth_company_id()) and (select has_permission('training.manage')) and (select employee_access_state()) = 'full')
  with check (company_id = (select auth_company_id()) and (select has_permission('training.manage')) and (select employee_access_state()) = 'full');

alter policy training_course_write_v2 on public.training_course
  using (company_id = (select auth_company_id()) and (select has_permission('training.manage')))
  with check (company_id = (select auth_company_id()) and (select has_permission('training.manage')));;
