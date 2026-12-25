revoke all on function public.replace_training_quiz(uuid, jsonb) from public, anon;
revoke all on function public.get_training_quiz_for_edit(uuid) from public, anon;
revoke all on function public.get_training_quiz(uuid) from public, anon;
revoke all on function public.submit_training_quiz(uuid, jsonb) from public, anon;
revoke all on function public.training_assignment_guard() from public, anon, authenticated;
grant execute on function public.replace_training_quiz(uuid, jsonb) to authenticated;
grant execute on function public.get_training_quiz_for_edit(uuid) to authenticated;
grant execute on function public.get_training_quiz(uuid) to authenticated;
grant execute on function public.submit_training_quiz(uuid, jsonb) to authenticated;;
