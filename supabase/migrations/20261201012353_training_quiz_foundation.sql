alter table public.training_course add column if not exists requires_quiz boolean not null default false;
alter table public.training_course add column if not exists quiz_pass_score numeric not null default 80 check (quiz_pass_score between 1 and 100);

create table if not exists public.training_quiz_item (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company(id) on delete cascade,
  course_id uuid not null references public.training_course(id) on delete cascade,
  position integer not null,
  question text not null,
  options jsonb not null,
  explanation text,
  created_at timestamptz not null default now(),
  check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 6)
);
create index if not exists training_quiz_item_course_idx on public.training_quiz_item (course_id, position);

create table if not exists public.training_quiz_key (
  item_id uuid primary key references public.training_quiz_item(id) on delete cascade,
  company_id uuid not null references public.company(id) on delete cascade,
  correct_index integer not null check (correct_index >= 0)
);

create table if not exists public.training_quiz_attempt (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.company(id) on delete cascade,
  assignment_id uuid not null references public.training_assignment(id) on delete cascade,
  employee_id uuid not null references public.employee(id) on delete cascade,
  course_id uuid not null references public.training_course(id) on delete cascade,
  score numeric not null,
  correct_count integer not null,
  total integer not null,
  passed boolean not null,
  answers jsonb not null,
  submitted_at timestamptz not null default now()
);
create index if not exists training_quiz_attempt_assignment_idx on public.training_quiz_attempt (assignment_id, submitted_at desc);

alter table public.training_quiz_item enable row level security;
alter table public.training_quiz_key enable row level security;
alter table public.training_quiz_attempt enable row level security;

revoke all on public.training_quiz_item from anon, authenticated;
revoke all on public.training_quiz_key from anon, authenticated;
revoke all on public.training_quiz_attempt from anon, authenticated;
grant select on public.training_quiz_item to authenticated;
grant select on public.training_quiz_attempt to authenticated;

create policy training_quiz_item_select on public.training_quiz_item for select to authenticated
  using (company_id = (select auth_company_id()) and (select has_permission('training.manage')));

create policy training_quiz_attempt_select on public.training_quiz_attempt for select to authenticated
  using (company_id = (select auth_company_id()) and (employee_id = (select auth_employee_id()) or can_act_on('training.manage', employee_id)));

alter policy company_access on public.training_quiz_question using (false) with check (false);;
