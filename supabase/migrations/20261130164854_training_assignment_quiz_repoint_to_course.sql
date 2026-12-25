alter table public.training_assignment drop constraint training_assignment_training_id_fkey;
alter table public.training_assignment add constraint training_assignment_training_id_fkey foreign key (training_id) references public.training_course(id) on delete cascade;
alter table public.training_quiz drop constraint training_quiz_training_id_fkey;
alter table public.training_quiz add constraint training_quiz_training_id_fkey foreign key (training_id) references public.training_course(id) on delete cascade;;
