-- Teachers need to read student profile rows (name, email) for enrollments,
-- attendance, and session setup. Default policy only allowed self-read.

drop policy if exists "Teachers can read profiles of students in their classes" on public.profiles;

create policy "Teachers can read profiles of students in their classes"
  on public.profiles for select using (
    exists (
      select 1
      from public.enrollments e
      join public.classes c on c.id = e.class_id
      where e.student_id = profiles.id
        and e.status = 'active'
        and c.teacher_id = auth.uid()
    )
  );
