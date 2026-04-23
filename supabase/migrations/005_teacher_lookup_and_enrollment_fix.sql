-- Students cannot SELECT other rows on public.profiles (RLS). Expose a narrow
-- lookup so they can resolve a teacher id by email for "join a class".
create or replace function public.lookup_teacher_by_email(p_email text)
returns uuid
language sql
security definer
set search_path = public
stable
as $$
  select id
  from public.profiles
  where role = 'teacher'
    and lower(trim(email)) = lower(trim(p_email))
  limit 1;
$$;

revoke all on function public.lookup_teacher_by_email(text) from public;
grant execute on function public.lookup_teacher_by_email(text) to authenticated;

-- Teacher invites may leave student_id null until the student exists; allow
-- enrollment when the pending invite matches the student by id OR email.
drop policy if exists "Students can enroll via accepted teacher invitation" on public.enrollments;

create policy "Students can enroll via accepted teacher invitation"
  on public.enrollments for insert with check (
    student_id = auth.uid()
    and exists (
      select 1
      from public.class_invitations i
      where i.class_id = enrollments.class_id
        and i.requested_by_role = 'teacher'
        and i.status = 'pending'
        and (
          i.student_id = auth.uid()
          or lower(trim(i.student_email)) = lower(trim(
            (select p.email from public.profiles p where p.id = auth.uid())
          ))
        )
    )
  );
