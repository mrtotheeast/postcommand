create or replace trigger training_assignment_guard_trg before update on public.training_assignment for each row execute function public.training_assignment_guard();;
