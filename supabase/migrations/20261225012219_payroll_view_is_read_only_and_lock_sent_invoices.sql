insert into public.permission_catalog (key,label,scope,grantable,min_level,sensitive,group_name,sort_order,default_roles)
select 'payroll.edit','Edit and export payroll',scope,grantable,min_level,sensitive,group_name,71,default_roles
from public.permission_catalog where key='payroll.view'
on conflict (key) do nothing;

alter policy payroll_run_write_v2 on public.payroll_run
using (company_id=(select auth_company_id()) and (select has_permission('payroll.view')) and (select has_permission('payroll.edit')))
with check (company_id=(select auth_company_id()) and (select has_permission('payroll.view')) and (select has_permission('payroll.edit')));

alter policy payroll_export_write_v2 on public.payroll_export
using (company_id=(select auth_company_id()) and (select has_permission('payroll.view')) and (select has_permission('payroll.edit')))
with check (company_id=(select auth_company_id()) and (select has_permission('payroll.view')) and (select has_permission('payroll.edit')));

create or replace function public.invoice_lock_sent() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if coalesce(auth.role(),'') = 'authenticated' and old.sent_at is not null and (
     new.sent_at is null
     or (new.company_id,new.client_id,new.invoice_number,new.issue_date,new.billing_period_start,new.billing_period_end,new.line_items,new.subtotal,new.tax,new.total)
        is distinct from
        (old.company_id,old.client_id,old.invoice_number,old.issue_date,old.billing_period_start,old.billing_period_end,old.line_items,old.subtotal,old.tax,old.total)
  ) then
    raise exception 'This invoice has been sent and can no longer be changed. Void it and create a new one.';
  end if;
  return new;
end $$;

drop trigger if exists invoice_lock_sent on public.invoice;
create trigger invoice_lock_sent before update on public.invoice
for each row execute function public.invoice_lock_sent();;
