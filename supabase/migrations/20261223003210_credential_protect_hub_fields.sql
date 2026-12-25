create or replace function public.credential_protect_hub_fields()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.source is not null or new.external_id is not null or new.verification_url is not null then
      raise exception 'source, external_id and verification_url are set by the NPS Hub sync only';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.source is distinct from old.source
       or new.external_id is distinct from old.external_id
       or new.verification_url is distinct from old.verification_url then
      raise exception 'source, external_id and verification_url are set by the NPS Hub sync only';
    end if;
  end if;
  return new;
end;
$$;

create trigger credential_protect_hub_fields
before insert or update on public.credential
for each row execute function public.credential_protect_hub_fields();;
