create or replace function public.invoice_block_empty_send()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.status = 'draft'
     and new.status in ('sent', 'paid', 'overdue')
     and (
       coalesce(new.total, 0) <= 0
       or not exists (select 1 from public.invoice_item ii where ii.invoice_id = new.id)
     ) then
    raise exception 'An invoice with no line items or a $0.00 total cannot be sent';
  end if;
  return new;
end;
$$;

create trigger invoice_block_empty_send
before update on public.invoice
for each row execute function public.invoice_block_empty_send();;
