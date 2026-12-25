create or replace function public.employee_access_state() returns text language sql stable security definer set search_path = public as $$
  select case
    when up.id is null then 'none'
    when not coalesce(up.is_active, true) then 'none'
    when e.id is null then 'full'
    when e.status = 'terminated' then 'none'
    when e.status in ('archived', 'suspended') then 'limited'
    else 'full'
  end
  from (select 1) s left join user_profile up on up.id = auth.uid() left join employee e on e.id = up.employee_id
$$;
revoke all on function public.employee_access_state() from public, anon;
grant execute on function public.employee_access_state() to authenticated, service_role;

create or replace function public.auth_company_id() returns uuid language sql stable set search_path = public as $$
  select case when public.employee_access_state() = 'none' then null else company_id end from user_profile where id = auth.uid()
$$;

create or replace function public.has_permission(p_key text) returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_role text;
  v_company uuid;
  v_emp uuid;
  v_level numeric;
  v_cat public.permission_catalog%rowtype;
  v_flag boolean;
  v_state text;
begin
  select up.role, up.company_id, up.employee_id into v_role, v_company, v_emp from public.user_profile up where up.id = auth.uid() and coalesce(up.is_active, true);
  if v_role is null or v_company is null or v_role = 'client' then return false; end if;
  v_state := public.employee_access_state();
  if v_state = 'none' then return false; end if;
  if v_state = 'limited' and p_key <> 'self.view_documents' then return false; end if;
  v_level := public.rank_level(v_company, v_role);
  if v_level >= 6 then return true; end if;
  select * into v_cat from public.permission_catalog where key = p_key;
  if not found then return false; end if;
  select o.granted into v_flag from public.employee_permission_override o where o.employee_id = v_emp and o.company_id = v_company and o.permission_key = p_key;
  if found then return coalesce(v_flag, false); end if;
  select rp.enabled into v_flag from public.role_permission rp where rp.company_id = v_company and rp.role = v_role and rp.permission = p_key;
  if found then return coalesce(v_flag, false); end if;
  return v_level >= v_cat.min_level or v_role = any (v_cat.default_roles);
end $$;;
