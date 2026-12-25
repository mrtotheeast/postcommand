revoke all on function public.employee_split_sync() from public, anon, authenticated;
revoke all on function public.rank_level(uuid, text) from public, anon;
grant execute on function public.rank_level(uuid, text) to authenticated, service_role;;
