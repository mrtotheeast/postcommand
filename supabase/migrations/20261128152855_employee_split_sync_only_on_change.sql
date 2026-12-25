create or replace function public.employee_split_sync() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or (new.base_hourly_rate, new.pay_rate, new.pay_rate_type, new.paychex_worker_id) is distinct from (old.base_hourly_rate, old.pay_rate, old.pay_rate_type, old.paychex_worker_id) then
    insert into employee_pay (employee_id, company_id, base_hourly_rate, pay_rate, pay_rate_type, paychex_worker_id) values (new.id, new.company_id, new.base_hourly_rate, new.pay_rate, new.pay_rate_type, new.paychex_worker_id)
    on conflict (employee_id) do update set base_hourly_rate = excluded.base_hourly_rate, pay_rate = excluded.pay_rate, pay_rate_type = excluded.pay_rate_type, paychex_worker_id = excluded.paychex_worker_id, updated_at = now();
  end if;
  if tg_op = 'INSERT' or (new.date_of_birth, new.address, new.phone_number, new.emergency_contact_name, new.emergency_contact_phone, new.emergency_contact_email, new.emergency_contact_relation) is distinct from (old.date_of_birth, old.address, old.phone_number, old.emergency_contact_name, old.emergency_contact_phone, old.emergency_contact_email, old.emergency_contact_relation) then
    insert into employee_private (employee_id, company_id, date_of_birth, address, phone_number, emergency_contact_name, emergency_contact_phone, emergency_contact_email, emergency_contact_relation) values (new.id, new.company_id, new.date_of_birth, new.address, new.phone_number, new.emergency_contact_name, new.emergency_contact_phone, new.emergency_contact_email, new.emergency_contact_relation)
    on conflict (employee_id) do update set date_of_birth = excluded.date_of_birth, address = excluded.address, phone_number = excluded.phone_number, emergency_contact_name = excluded.emergency_contact_name, emergency_contact_phone = excluded.emergency_contact_phone, emergency_contact_email = excluded.emergency_contact_email, emergency_contact_relation = excluded.emergency_contact_relation, updated_at = now();
  end if;
  if tg_op = 'INSERT' or (new.notes, new.suspended_reason, new.terminated_reason, new.archived_reason, new.is_rehirable) is distinct from (old.notes, old.suspended_reason, old.terminated_reason, old.archived_reason, old.is_rehirable) then
    insert into employee_hr (employee_id, company_id, notes, suspended_reason, terminated_reason, archived_reason, is_rehirable) values (new.id, new.company_id, new.notes, new.suspended_reason, new.terminated_reason, new.archived_reason, new.is_rehirable)
    on conflict (employee_id) do update set notes = excluded.notes, suspended_reason = excluded.suspended_reason, terminated_reason = excluded.terminated_reason, archived_reason = excluded.archived_reason, is_rehirable = excluded.is_rehirable, updated_at = now();
  end if;
  return new;
end;
$$;;
