alter table public.timesheet add column if not exists period_closed_at timestamptz;
alter table public.timesheet add column if not exists period_closed_by uuid;
alter table public.timesheet add column if not exists is_manual_entry boolean not null default false;
alter table public.timesheet add column if not exists entered_by uuid references public.employee(id) on delete set null;

create or replace function public.timesheet_work_date(p_site uuid, p_company uuid, p_at timestamptz) returns date
language plpgsql stable security definer set search_path to 'public' as $$
declare
  tz text;
begin
  select s.timezone into tz from public.site s where s.id = p_site;
  if tz is null or not exists (select 1 from pg_timezone_names where name = tz) then
    select c.timezone into tz from public.company c where c.id = p_company;
  end if;
  if tz is null or not exists (select 1 from pg_timezone_names where name = tz) then
    tz := 'America/New_York';
  end if;
  return (p_at at time zone tz)::date;
end $$;

revoke all on function public.timesheet_work_date(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.timesheet_work_date(uuid, uuid, timestamptz) to authenticated, service_role;

create or replace function public.timesheet_guard() returns trigger
language plpgsql set search_path to 'public' as $$
declare
  me uuid;
  is_own boolean;
  bookkeeping text[] := array['clock_out','clock_out_location','clock_out_photo_url','total_hours','status','updated_at','invoiced_at','period_closed_at','period_closed_by'];
begin
  if coalesce(auth.role(),'') <> 'authenticated' then
    return coalesce(new, old);
  end if;

  me := public.auth_employee_id();

  if tg_op = 'DELETE' then
    if old.employee_id = me then
      raise exception 'You cannot delete your own timesheet.';
    end if;
    if old.period_closed_at is not null and not public.has_permission('payroll.edit') then
      raise exception 'This timesheet is in a closed pay period and can no longer be changed.';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.period_closed_at is not null or new.period_closed_by is not null then
      raise exception 'Use Close Period to close a pay period.';
    end if;
    if new.employee_id = me then
      if new.is_manual_entry or new.clock_out is not null or coalesce(new.status,'pending') <> 'pending' then
        raise exception 'You cannot add a manual entry for yourself. Ask a supervisor.';
      end if;
      if new.shift_id is not null and not exists (
        select 1 from public.shift s
        where s.id = new.shift_id and s.employee_id = new.employee_id and s.company_id = new.company_id
      ) then
        raise exception 'That shift is not assigned to you.';
      end if;
      new.clock_in := now();
      new.date := public.timesheet_work_date(new.site_id, new.company_id, new.clock_in);
      new.status := 'pending';
      new.clock_out := null;
      new.clock_out_location := null;
      new.clock_out_photo_url := null;
      new.total_hours := null;
      new.reviewed_by := null;
      new.reviewed_at := null;
      new.rejection_reason := null;
      new.invoiced_at := null;
      new.entered_by := null;
    elsif new.is_manual_entry then
      new.entered_by := me;
    else
      new.entered_by := null;
    end if;
    return new;
  end if;

  is_own := old.employee_id = me or new.employee_id = me;

  if (new.period_closed_at, new.period_closed_by) is distinct from (old.period_closed_at, old.period_closed_by) then
    if not public.has_permission('payroll.edit') then
      raise exception 'Closing a pay period needs the Edit and export payroll permission.';
    end if;
    if new.period_closed_at is not null and old.status is distinct from 'approved' then
      raise exception 'Only approved timesheets can be closed.';
    end if;
    if new.period_closed_at is not null then
      new.period_closed_by := auth.uid();
    end if;
  end if;

  if (new.is_manual_entry, new.entered_by) is distinct from (old.is_manual_entry, old.entered_by) then
    raise exception 'Whether a timesheet is a manual entry, and who entered it, cannot be changed.';
  end if;

  if old.period_closed_at is not null
     and (to_jsonb(new) - array['invoiced_at','updated_at','period_closed_at','period_closed_by'])
         is distinct from
         (to_jsonb(old) - array['invoiced_at','updated_at','period_closed_at','period_closed_by'])
     and not public.has_permission('payroll.edit') then
    raise exception 'This timesheet is in a closed pay period and can no longer be changed.';
  end if;

  if is_own then
    if (to_jsonb(new) - bookkeeping) is distinct from (to_jsonb(old) - bookkeeping) then
      raise exception 'You can only clock out of your own timesheet. Ask a supervisor to correct it.';
    end if;
    if new.invoiced_at is distinct from old.invoiced_at and not public.has_permission('invoices.edit') then
      raise exception 'You can only clock out of your own timesheet. Ask a supervisor to correct it.';
    end if;
    if (new.clock_out, new.clock_out_location, new.clock_out_photo_url, new.total_hours, new.status)
       is distinct from
       (old.clock_out, old.clock_out_location, old.clock_out_photo_url, old.total_hours, old.status) then
      if old.clock_out is not null or old.status is distinct from 'pending' then
        raise exception 'You can only clock out of your own timesheet. Ask a supervisor to correct it.';
      end if;
      new.clock_out := now();
      new.total_hours := round((extract(epoch from (new.clock_out - new.clock_in)) / 3600)::numeric, 2);
      new.status := 'pending';
    end if;
  end if;

  return new;
end $$;

drop trigger if exists timesheet_guard on public.timesheet;
create trigger timesheet_guard before insert or update or delete on public.timesheet
for each row execute function public.timesheet_guard();

alter policy timesheet_update_own_v2 on public.timesheet
using (company_id = (select auth_company_id()) and employee_id = (select auth_employee_id()) and reviewed_by is null and clock_out is null and status = 'pending')
with check (company_id = (select auth_company_id()) and employee_id = (select auth_employee_id()) and reviewed_by is null and status = 'pending');

drop policy if exists timesheet_insert_manual_v2 on public.timesheet;
create policy timesheet_insert_manual_v2 on public.timesheet for insert to authenticated
with check (
  company_id = (select auth_company_id())
  and employee_id is distinct from (select auth_employee_id())
  and can_act_on('timesheets.approve', employee_id)
  and is_manual_entry
  and entered_by = (select auth_employee_id())
);

create or replace function public.close_pay_period(p_start date, p_end date) returns integer
language plpgsql security definer set search_path to 'public' as $$
declare
  n integer;
begin
  if not public.has_permission('payroll.edit') then
    raise exception 'Closing a pay period needs the Edit and export payroll permission.';
  end if;
  if p_start is null or p_end is null or p_end < p_start then
    raise exception 'Choose a valid pay period.';
  end if;
  update public.timesheet
  set period_closed_at = now(), period_closed_by = auth.uid()
  where company_id = public.auth_company_id()
    and status = 'approved'
    and period_closed_at is null
    and date between p_start and p_end;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.close_pay_period(date, date) from public, anon;
grant execute on function public.close_pay_period(date, date) to authenticated, service_role;

update public.invoice
set sent_at = coalesce(created_at, now())
where sent_at is null
  and status in ('sent','paid','overdue');

create or replace function public.invoice_lock_sent() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if coalesce(auth.role(),'') = 'authenticated' and old.sent_at is not null and (
     new.sent_at is null
     or (new.company_id,new.client_id,new.invoice_number,new.issue_date,new.billing_period_start,new.billing_period_end,new.line_items,new.subtotal,new.tax,new.total,
         new.due_date,new.client_email,new.client_address,new.notes)
        is distinct from
        (old.company_id,old.client_id,old.invoice_number,old.issue_date,old.billing_period_start,old.billing_period_end,old.line_items,old.subtotal,old.tax,old.total,
         old.due_date,old.client_email,old.client_address,old.notes)
  ) then
    raise exception 'This invoice has been sent and can no longer be changed. Void it and create a new one.';
  end if;
  return new;
end $$;

alter table public.invoice add column if not exists voided_at timestamptz;
alter table public.invoice add column if not exists voided_by uuid;

create or replace function public.invoice_void_guard() returns trigger
language plpgsql set search_path to 'public' as $$
declare
  is_user boolean := coalesce(auth.role(),'') = 'authenticated';
begin
  if tg_op = 'UPDATE' and old.status = 'void' then
    if is_user then
      raise exception 'This invoice has been voided and can no longer be changed.';
    end if;
    return new;
  end if;

  if new.status = 'void' then
    if tg_op = 'UPDATE' and old.status = 'paid' and is_user then
      raise exception 'A paid invoice cannot be voided.';
    end if;
    new.voided_at := now();
    new.voided_by := auth.uid();
  elsif is_user then
    new.voided_at := null;
    new.voided_by := null;
  end if;

  return new;
end $$;

drop trigger if exists invoice_void_guard on public.invoice;
create trigger invoice_void_guard before insert or update on public.invoice
for each row execute function public.invoice_void_guard();;
