-- Add 'draft' status to lesson_packets so AI-generated packets
-- sit in review before the teacher publishes them to students.
alter table public.lesson_packets
  drop constraint if exists lesson_packets_status_check;

alter table public.lesson_packets
  add constraint lesson_packets_status_check
  check (status in ('pending', 'processing', 'draft', 'ready', 'failed'));
