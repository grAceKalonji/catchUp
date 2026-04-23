-- Fix RLS recursion between classes and enrollments.
-- Existing policy on classes referenced enrollments directly, while
-- enrollments policies referenced classes, causing circular evaluation.

create or replace function public.is_enrolled_in_class(_class_id uuid, _user_id uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.enrollments e
    where e.class_id = _class_id
      and e.student_id = _user_id
      and e.status = 'active'
  );
$$;

drop policy if exists "Students can view enrolled classes" on public.classes;

create policy "Students can view enrolled classes"
  on public.classes for select using (
    public.is_enrolled_in_class(classes.id, auth.uid())
  );
