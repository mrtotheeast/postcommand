alter policy training_assign_insert_v2 on public.training_assignment
  with check (company_id = (select auth_company_id()) and can_act_on('training.manage', employee_id));

alter policy training_assign_update_v2 on public.training_assignment
  using (company_id = (select auth_company_id()) and (employee_id = (select auth_employee_id()) or can_act_on('training.manage', employee_id)))
  with check (company_id = (select auth_company_id()) and (employee_id = (select auth_employee_id()) or can_act_on('training.manage', employee_id)));

alter policy training_assign_delete_v2 on public.training_assignment
  using (company_id = (select auth_company_id()) and employee_id is distinct from (select auth_employee_id()) and can_act_on('training.manage', employee_id));

create or replace function public.replace_training_slides(p_course uuid, p_slides jsonb)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_company uuid;
begin
  select company_id into v_company from public.training_course where id = p_course;
  if v_company is null then
    raise exception 'Course not found';
  end if;
  if jsonb_typeof(p_slides) is distinct from 'array' then
    raise exception 'Slides must be an array';
  end if;
  if jsonb_array_length(p_slides) > 60 then
    raise exception 'Too many slides';
  end if;
  delete from public.training_slide where course_id = p_course;
  insert into public.training_slide (company_id, course_id, position, title, body, image_path, video_path, video_url, speaker_notes)
  select v_company, p_course, t.ord::int, coalesce(t.s->>'title', ''), coalesce(t.s->>'body', ''), nullif(t.s->>'image_path', ''), nullif(t.s->>'video_path', ''), nullif(t.s->>'video_url', ''), nullif(t.s->>'speaker_notes', '')
  from jsonb_array_elements(p_slides) with ordinality as t(s, ord);
  update public.training_course set updated_at = now() where id = p_course;
end;
$$;

revoke all on function public.replace_training_slides(uuid, jsonb) from public, anon;
grant execute on function public.replace_training_slides(uuid, jsonb) to authenticated;;
