create or replace function public.timesheet_closed_needs_payroll_edit() returns trigger
language plpgsql set search_path to 'public' as $$
declare
  touches_closed boolean;
begin
  if coalesce(auth.role(),'') <> 'authenticated' then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    touches_closed := new.status = 'closed';
  elsif tg_op = 'DELETE' then
    touches_closed := old.status = 'closed';
  else
    touches_closed :=
      coalesce(new.status = 'closed',false) <> coalesce(old.status = 'closed',false)
      or (coalesce(old.status = 'closed',false) and
          (new.company_id,new.employee_id,new.date,new.clock_in,new.clock_out,new.total_hours)
          is distinct from
          (old.company_id,old.employee_id,old.date,old.clock_in,old.clock_out,old.total_hours));
  end if;

  if coalesce(touches_closed,false) and not public.has_permission('payroll.edit') then
    raise exception 'Closing a pay period, or changing a closed timesheet, needs the Edit and export payroll permission.';
  end if;

  return coalesce(new, old);
end $$;

drop trigger if exists timesheet_closed_needs_payroll_edit on public.timesheet;
create trigger timesheet_closed_needs_payroll_edit before insert or update or delete on public.timesheet
for each row execute function public.timesheet_closed_needs_payroll_edit();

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
for each row execute function public.invoice_void_guard();
