create or replace function public.employee_retention_end(p_employee uuid) returns date language sql stable security definer set search_path = public as $$
  select case
    when e.status = 'terminated' then (coalesce(e.terminated_date, e.terminated_at::date, current_date) + interval '7 years')::date
    when e.status = 'archived' then 'infinity'::date
    else null
  end
  from employee e where e.id = p_employee
$$;
revoke all on function public.employee_retention_end(uuid) from public, anon;
grant execute on function public.employee_retention_end(uuid) to authenticated, service_role;

create or replace function public.retention_guard_child() returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_end date;
begin
  if current_setting('app.retention_purge', true) = 'on' then
    return old;
  end if;
  v_end := public.employee_retention_end(old.employee_id);
  if v_end is not null and current_date < v_end then
    raise exception 'This record is under a 7 year retention hold and cannot be deleted.';
  end if;
  return old;
end $$;
revoke all on function public.retention_guard_child() from public, anon, authenticated;

create or replace function public.retention_guard_employee() returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_end date;
begin
  if current_setting('app.retention_purge', true) = 'on' then
    return old;
  end if;
  v_end := public.employee_retention_end(old.id);
  if v_end is not null and current_date < v_end then
    raise exception 'This employee is under a 7 year retention hold and cannot be deleted.';
  end if;
  if exists (select 1 from employee_writeup where employee_id = old.id)
     or exists (select 1 from employee_disciplinary where employee_id = old.id)
     or exists (select 1 from employee_document where employee_id = old.id)
     or exists (select 1 from training_certificate where employee_id = old.id)
     or exists (select 1 from training_assignment where employee_id = old.id)
     or exists (select 1 from employee_credential where employee_id = old.id)
     or exists (select 1 from credential where employee_id = old.id)
     or exists (select 1 from hr_document_acknowledgment where employee_id = old.id) then
    raise exception 'This employee has write-ups, training, credentials or documents on file and cannot be deleted. Terminate or archive them instead.';
  end if;
  return old;
end $$;
revoke all on function public.retention_guard_employee() from public, anon, authenticated;

drop trigger if exists retention_guard on public.employee;
create trigger retention_guard before delete on public.employee for each row execute function public.retention_guard_employee();

drop trigger if exists retention_guard on public.employee_writeup;
create trigger retention_guard before delete on public.employee_writeup for each row execute function public.retention_guard_child();
drop trigger if exists retention_guard on public.employee_disciplinary;
create trigger retention_guard before delete on public.employee_disciplinary for each row execute function public.retention_guard_child();
drop trigger if exists retention_guard on public.employee_document;
create trigger retention_guard before delete on public.employee_document for each row execute function public.retention_guard_child();
drop trigger if exists retention_guard on public.training_certificate;
create trigger retention_guard before delete on public.training_certificate for each row execute function public.retention_guard_child();
drop trigger if exists retention_guard on public.training_assignment;
create trigger retention_guard before delete on public.training_assignment for each row execute function public.retention_guard_child();
drop trigger if exists retention_guard on public.employee_credential;
create trigger retention_guard before delete on public.employee_credential for each row execute function public.retention_guard_child();
drop trigger if exists retention_guard on public.credential;
create trigger retention_guard before delete on public.credential for each row execute function public.retention_guard_child();
drop trigger if exists retention_guard on public.hr_document_acknowledgment;
create trigger retention_guard before delete on public.hr_document_acknowledgment for each row execute function public.retention_guard_child();;
