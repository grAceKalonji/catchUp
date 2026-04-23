-- Allow authenticated users to create their own profile row when the
-- auth trigger did not run (e.g. legacy projects) or as a safe fallback.

create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);
