-- ============================================================
-- catchUp — Initial Schema
-- Run this in your Supabase SQL editor to set up the database
-- ============================================================

-- Enable UUID generation
create extension if not exists "pgcrypto";

-- ────────────────────────────────────────────────────────────
-- PROFILES
-- Extends the built-in auth.users table with app-level fields
-- ────────────────────────────────────────────────────────────
create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  full_name    text not null,
  email        text not null,
  role         text not null check (role in ('teacher', 'student')),
  school_name  text,
  created_at   timestamptz default now()
);

alter table public.profiles enable row level security;

create policy "Users can read own profile"
  on public.profiles for select using (auth.uid() = id);

create policy "Users can update own profile"
  on public.profiles for update using (auth.uid() = id);

-- Auto-create profile row when a user signs up
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer as $$
begin
  insert into public.profiles (id, full_name, email, role, school_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    new.email,
    coalesce(new.raw_user_meta_data->>'role', 'student'),
    new.raw_user_meta_data->>'school_name'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- ────────────────────────────────────────────────────────────
-- CLASSES
-- ────────────────────────────────────────────────────────────
create table public.classes (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null references public.profiles(id) on delete cascade,
  class_name  text not null,
  subject     text not null,
  period      text,
  created_at  timestamptz default now()
);

alter table public.classes enable row level security;

create policy "Teachers manage their own classes"
  on public.classes for all using (auth.uid() = teacher_id);


-- ────────────────────────────────────────────────────────────
-- ENROLLMENTS
-- ────────────────────────────────────────────────────────────
create table public.enrollments (
  id          uuid primary key default gen_random_uuid(),
  class_id    uuid not null references public.classes(id) on delete cascade,
  student_id  uuid not null references public.profiles(id) on delete cascade,
  status      text default 'active' check (status in ('active', 'inactive')),
  created_at  timestamptz default now(),
  unique (class_id, student_id)
);

alter table public.enrollments enable row level security;

create policy "Teachers manage enrollments for their classes"
  on public.enrollments for all using (
    exists (select 1 from public.classes where id = class_id and teacher_id = auth.uid())
  );

create policy "Students view their own enrollments"
  on public.enrollments for select using (auth.uid() = student_id);

-- Security definer function avoids circular RLS evaluation between
-- classes -> enrollments and enrollments -> classes.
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

create policy "Students can view enrolled classes"
  on public.classes for select using (
    public.is_enrolled_in_class(classes.id, auth.uid())
  );


-- ────────────────────────────────────────────────────────────
-- SESSIONS
-- ────────────────────────────────────────────────────────────
create table public.sessions (
  id                uuid primary key default gen_random_uuid(),
  class_id          uuid not null references public.classes(id) on delete cascade,
  session_date      date not null,
  had_absence       boolean default false,
  recording_status  text default 'pending' check (recording_status in ('pending', 'uploaded')),
  created_at        timestamptz default now()
);

alter table public.sessions enable row level security;

create policy "Teachers manage sessions for their classes"
  on public.sessions for all using (
    exists (select 1 from public.classes where id = class_id and teacher_id = auth.uid())
  );

create policy "Students view sessions for enrolled classes"
  on public.sessions for select using (
    exists (
      select 1 from public.enrollments
      where class_id = sessions.class_id and student_id = auth.uid()
    )
  );


-- ────────────────────────────────────────────────────────────
-- ATTENDANCE
-- ────────────────────────────────────────────────────────────
create table public.attendance (
  id                 uuid primary key default gen_random_uuid(),
  session_id         uuid not null references public.sessions(id) on delete cascade,
  student_id         uuid not null references public.profiles(id) on delete cascade,
  attendance_status  text not null check (attendance_status in ('present', 'absent')),
  created_at         timestamptz default now(),
  unique (session_id, student_id)
);

alter table public.attendance enable row level security;

create policy "Teachers manage attendance for their sessions"
  on public.attendance for all using (
    exists (
      select 1 from public.sessions s
      join public.classes c on c.id = s.class_id
      where s.id = session_id and c.teacher_id = auth.uid()
    )
  );

create policy "Students view their own attendance"
  on public.attendance for select using (auth.uid() = student_id);


-- ────────────────────────────────────────────────────────────
-- RECORDINGS
-- ────────────────────────────────────────────────────────────
create table public.recordings (
  id               uuid primary key default gen_random_uuid(),
  session_id       uuid not null references public.sessions(id) on delete cascade,
  file_path        text not null,
  duration_seconds integer,
  uploaded_at      timestamptz default now()
);

alter table public.recordings enable row level security;

create policy "Teachers manage recordings for their sessions"
  on public.recordings for all using (
    exists (
      select 1 from public.sessions s
      join public.classes c on c.id = s.class_id
      where s.id = session_id and c.teacher_id = auth.uid()
    )
  );


-- ────────────────────────────────────────────────────────────
-- LESSON PACKETS
-- ────────────────────────────────────────────────────────────
create table public.lesson_packets (
  id              uuid primary key default gen_random_uuid(),
  session_id      uuid not null references public.sessions(id) on delete cascade,
  transcript      text,
  summary         text,
  key_points_json jsonb default '[]',
  status          text default 'pending' check (status in ('pending', 'processing', 'ready', 'failed')),
  created_at      timestamptz default now(),
  updated_at      timestamptz default now()
);

alter table public.lesson_packets enable row level security;

create policy "Teachers manage packets for their sessions"
  on public.lesson_packets for all using (
    exists (
      select 1 from public.sessions s
      join public.classes c on c.id = s.class_id
      where s.id = session_id and c.teacher_id = auth.uid()
    )
  );

create policy "Absent students can view ready packets"
  on public.lesson_packets for select using (
    status = 'ready' and
    exists (
      select 1 from public.attendance
      where session_id = lesson_packets.session_id
        and student_id = auth.uid()
        and attendance_status = 'absent'
    )
  );


-- ────────────────────────────────────────────────────────────
-- QUIZZES
-- ────────────────────────────────────────────────────────────
create table public.quizzes (
  id               uuid primary key default gen_random_uuid(),
  lesson_packet_id uuid not null references public.lesson_packets(id) on delete cascade,
  title            text not null,
  question_count   integer default 0,
  created_at       timestamptz default now()
);

alter table public.quizzes enable row level security;

create policy "Teachers manage quizzes for their packets"
  on public.quizzes for all using (
    exists (
      select 1 from public.lesson_packets lp
      join public.sessions s on s.id = lp.session_id
      join public.classes c on c.id = s.class_id
      where lp.id = lesson_packet_id and c.teacher_id = auth.uid()
    )
  );

create policy "Absent students can view quizzes for ready packets"
  on public.quizzes for select using (
    exists (
      select 1 from public.lesson_packets lp
      join public.attendance att on att.session_id = lp.session_id
      where lp.id = lesson_packet_id
        and att.student_id = auth.uid()
        and att.attendance_status = 'absent'
        and lp.status = 'ready'
    )
  );


-- ────────────────────────────────────────────────────────────
-- QUIZ QUESTIONS
-- ────────────────────────────────────────────────────────────
create table public.quiz_questions (
  id             uuid primary key default gen_random_uuid(),
  quiz_id        uuid not null references public.quizzes(id) on delete cascade,
  question_text  text not null,
  options_json   jsonb not null default '[]',
  correct_answer text not null,
  created_at     timestamptz default now()
);

alter table public.quiz_questions enable row level security;

create policy "Teachers manage questions for their quizzes"
  on public.quiz_questions for all using (
    exists (
      select 1 from public.quizzes q
      join public.lesson_packets lp on lp.id = q.lesson_packet_id
      join public.sessions s on s.id = lp.session_id
      join public.classes c on c.id = s.class_id
      where q.id = quiz_id and c.teacher_id = auth.uid()
    )
  );

create policy "Absent students can view quiz questions"
  on public.quiz_questions for select using (
    exists (
      select 1 from public.quizzes q
      join public.lesson_packets lp on lp.id = q.lesson_packet_id
      join public.attendance att on att.session_id = lp.session_id
      where q.id = quiz_id
        and att.student_id = auth.uid()
        and att.attendance_status = 'absent'
        and lp.status = 'ready'
    )
  );


-- ────────────────────────────────────────────────────────────
-- QUIZ ATTEMPTS
-- ────────────────────────────────────────────────────────────
create table public.quiz_attempts (
  id           uuid primary key default gen_random_uuid(),
  quiz_id      uuid not null references public.quizzes(id) on delete cascade,
  student_id   uuid not null references public.profiles(id) on delete cascade,
  score        integer not null,
  total        integer not null,
  completed_at timestamptz default now(),
  unique (quiz_id, student_id)
);

alter table public.quiz_attempts enable row level security;

create policy "Students manage their own attempts"
  on public.quiz_attempts for all using (auth.uid() = student_id);

create policy "Teachers can view attempts for their quizzes"
  on public.quiz_attempts for select using (
    exists (
      select 1 from public.quizzes q
      join public.lesson_packets lp on lp.id = q.lesson_packet_id
      join public.sessions s on s.id = lp.session_id
      join public.classes c on c.id = s.class_id
      where q.id = quiz_id and c.teacher_id = auth.uid()
    )
  );


-- ────────────────────────────────────────────────────────────
-- Supabase Storage bucket for audio recordings
-- Run this separately or via the Supabase dashboard:
--
-- insert into storage.buckets (id, name, public)
-- values ('recordings', 'recordings', false);
--
-- create policy "Teachers can upload recordings"
--   on storage.objects for insert
--   with check (bucket_id = 'recordings' and auth.role() = 'authenticated');
--
-- create policy "Service role can read recordings"
--   on storage.objects for select
--   using (bucket_id = 'recordings');
-- ────────────────────────────────────────────────────────────
