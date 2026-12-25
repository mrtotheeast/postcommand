create or replace function public.set_employee_status(p_employee uuid, p_status text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_system boolean := false;
  v_actor_company uuid;
  v_actor_emp uuid;
  v_actor_name text;
  v_key text;
  e record;
begin
  select * into e from employee where id = p_employee;
  if not found then
    raise exception 'Employee not found.';
  end if;
  if p_status is null or p_status not in ('active', 'inactive', 'terminated', 'suspended', 'on_leave', 'archived') then
    raise exception 'That is not a valid status.';
  end if;
  if e.status = p_status then
    raise exception 'No change: the employee already has that status.';
  end if;

  v_key := case
    when p_status = 'suspended' then 'employees.suspend'
    when p_status = 'terminated' then 'employees.terminate'
    when p_status = 'archived' then 'employees.archive'
    when p_status = 'active' and e.status = 'terminated' then 'employees.rehire'
    when p_status = 'active' and e.status = 'archived' then 'employees.archive'
    when p_status = 'active' and e.status = 'suspended' then 'employees.suspend'
    else 'employees.edit'
  end;

  if v_uid is null then
    if coalesce(auth.role(), '') = 'service_role' or session_user in ('postgres', 'supabase_admin') then
      v_system := true;
    else
      raise exception 'Not signed in.';
    end if;
  else
    select up.company_id, up.employee_id into v_actor_company, v_actor_emp from user_profile up where up.id = v_uid and up.is_active;
    if v_actor_company is distinct from e.company_id then
      raise exception 'You can only change employees inside your own company.';
    end if;
    if not has_permission(v_key) then
      raise exception 'You do not have permission to make this status change.';
    end if;
    if v_actor_emp is not distinct from p_employee then
      raise exception 'You cannot change your own status.';
    end if;
    if not can_act_on(v_key, p_employee) then
      raise exception 'You can only change the status of someone below your rank.';
    end if;
    select trim(coalesce(x.first_name, '') || ' ' || coalesce(x.last_name, '')) into v_actor_name from employee x where x.id = v_actor_emp;
  end if;

  if p_status in ('suspended', 'terminated', 'archived') and nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'A reason is required.';
  end if;

  if p_status in ('suspended', 'terminated', 'archived', 'inactive') and e.role = 'super_admin' then
    if not exists (select 1 from user_profile up where up.company_id = e.company_id and up.role = 'super_admin' and up.is_active and up.employee_id is distinct from p_employee) then
      raise exception 'You cannot remove the last super admin of a company.';
    end if;
  end if;

  perform set_config('app.employee_admin', 'on', true);
  update employee set
    status = p_status,
    suspended_at = case when p_status = 'suspended' then now() when p_status = 'active' then null else suspended_at end,
    terminated_at = case when p_status = 'terminated' then now() when p_status = 'active' then null else terminated_at end,
    terminated_date = case when p_status = 'terminated' then current_date when p_status = 'active' then null else terminated_date end,
    archived_at = case when p_status = 'archived' then now() when p_status = 'active' then null else archived_at end
  where id = p_employee;
  perform set_config('app.employee_admin', 'off', true);

  insert into employee_hr (employee_id, company_id, suspended_reason, terminated_reason, archived_reason)
  values (p_employee, e.company_id, case when p_status = 'suspended' then p_reason end, case when p_status = 'terminated' then p_reason end, case when p_status = 'archived' then p_reason end)
  on conflict (employee_id) do update set
    suspended_reason = case when p_status = 'suspended' then p_reason when p_status = 'active' then null else employee_hr.suspended_reason end,
    terminated_reason = case when p_status = 'terminated' then p_reason when p_status = 'active' then null else employee_hr.terminated_reason end,
    archived_reason = case when p_status = 'archived' then p_reason when p_status = 'active' then null else employee_hr.archived_reason end,
    updated_at = now();

  insert into employee_change_log (company_id, employee_id, changed_by_id, changed_by_name, changed_by_role, field_name, field_label, old_value, new_value, change_type, notes)
  values (e.company_id, p_employee, v_actor_emp, case when v_system then 'System' else v_actor_name end, case when v_system then 'system' else (select up.role from user_profile up where up.id = v_uid) end, 'status', 'Status', e.status, p_status, 'status_change', p_reason);

  return jsonb_build_object('employee_id', p_employee, 'old_status', e.status, 'new_status', p_status);
end;
$$;

revoke all on function public.set_employee_status(uuid, text, text) from public, anon;
grant execute on function public.set_employee_status(uuid, text, text) to authenticated, service_role;;
