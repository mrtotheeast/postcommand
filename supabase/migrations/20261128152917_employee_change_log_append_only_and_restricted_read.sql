drop policy if exists "company scope" on public.employee_change_log;
create policy employee_change_log_read on public.employee_change_log for select to authenticated using (company_id = (select auth_company_id()) and (has_permission('audit.view') or can_act_on('employees.edit', employee_id)));
revoke update, delete, truncate on public.employee_change_log from authenticated, anon;;
