-- Two-way class join workflow:
-- - teacher invites student by email
-- - student requests to join a teacher's class
-- - opposite side can accept/decline from dashboard invitations

create table public.class_invitations (
  id                uuid primary key default gen_random_uuid(),
  class_id          uuid not null references public.classes(id) on delete cascade,
  teacher_id        uuid not null references public.profiles(id) on delete cascade,
  student_id        uuid references public.profiles(id) on delete cascade,
  teacher_email     text not null,
  student_email     text not null,
  requested_by_role text not null check (requested_by_role in ('teacher', 'student')),
  status            text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at        timestamptz default now(),
  responded_at      timestamptz
);

alter table public.class_invitations enable row level security;

create index idx_class_invitations_class_id on public.class_invitations(class_id);
create index idx_class_invitations_teacher_id on public.class_invitations(teacher_id);
create index idx_class_invitations_student_id on public.class_invitations(student_id);
create index idx_class_invitations_student_email on public.class_invitations(student_email);
create index idx_class_invitations_status on public.class_invitations(status);

-- View invitations where user is either the owning teacher or invited/requesting student.
create policy "Teachers can view class invitations for their classes"
  on public.class_invitations for select using (
    exists (
      select 1 from public.classes c
      where c.id = class_id and c.teacher_id = auth.uid()
    )
  );

create policy "Students can view their class invitations"
  on public.class_invitations for select using (
    auth.uid() = student_id
    or lower(student_email) = lower(coalesce((select p.email from public.profiles p where p.id = auth.uid()), ''))
  );

-- Teacher invites student by email to their own class.
create policy "Teachers can create invitations for own classes"
  on public.class_invitations for insert with check (
    requested_by_role = 'teacher'
    and teacher_id = auth.uid()
    and exists (
      select 1 from public.classes c
      where c.id = class_id and c.teacher_id = auth.uid()
    )
  );

-- Student requests to join a class.
create policy "Students can request to join classes"
  on public.class_invitations for insert with check (
    requested_by_role = 'student'
    and student_id = auth.uid()
  );

-- Teacher responds to student requests.
create policy "Teachers can respond to student requests"
  on public.class_invitations for update using (
    requested_by_role = 'student'
    and exists (
      select 1 from public.classes c
      where c.id = class_id and c.teacher_id = auth.uid()
    )
  ) with check (
    requested_by_role = 'student'
    and exists (
      select 1 from public.classes c
      where c.id = class_id and c.teacher_id = auth.uid()
    )
  );

-- Student responds to teacher invitations.
create policy "Students can respond to teacher invitations"
  on public.class_invitations for update using (
    requested_by_role = 'teacher'
    and (
      auth.uid() = student_id
      or lower(student_email) = lower(coalesce((select p.email from public.profiles p where p.id = auth.uid()), ''))
    )
  ) with check (
    requested_by_role = 'teacher'
    and (
      auth.uid() = student_id
      or lower(student_email) = lower(coalesce((select p.email from public.profiles p where p.id = auth.uid()), ''))
    )
  );

-- Student can self-enroll only when accepting a teacher invitation.
create policy "Students can enroll via accepted teacher invitation"
  on public.enrollments for insert with check (
    student_id = auth.uid()
    and exists (
      select 1 from public.class_invitations i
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

-- Allow students to browse available classes (used when searching by teacher email).
create policy "Students can browse classes"
  on public.classes for select using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'student'
    )
  );
