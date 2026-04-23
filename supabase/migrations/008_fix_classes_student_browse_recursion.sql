-- "Students can browse classes" referenced public.profiles directly. The policy
-- "Teachers can read profiles of students in their classes" joins classes again,
-- causing infinite recursion when a student selects from classes.
--
-- Use SECURITY DEFINER so the role check reads profiles without re-entering RLS.

create or replace function public.auth_is_student()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'student'
  );
$$;

revoke all on function public.auth_is_student() from public;
grant execute on function public.auth_is_student() to authenticated;

drop policy if exists "Students can browse classes" on public.classes;

create policy "Students can browse classes"
  on public.classes for select
  using (public.auth_is_student());
