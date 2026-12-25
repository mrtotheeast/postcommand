create or replace function public.is_platform_owner() returns boolean language sql stable set search_path = public as $$
  select exists (
    select 1 from user_profile up
    join company c on c.id = up.company_id
    where up.id = auth.uid()
      and up.is_active
      and up.role = 'super_admin'
      and c.is_platform_owner = true
  )
$$;;
