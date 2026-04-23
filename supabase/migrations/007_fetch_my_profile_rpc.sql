-- Reliable read of the signed-in user's profile row for the app bootstrap.
-- Some deployments can end up with overlapping RLS policies on public.profiles;
-- this function only ever returns the row for auth.uid() and bypasses RLS.

create or replace function public.fetch_my_profile()
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select to_jsonb(p.*)
  from public.profiles p
  where p.id = auth.uid()
  limit 1;
$$;

revoke all on function public.fetch_my_profile() from public;
grant execute on function public.fetch_my_profile() to authenticated;
