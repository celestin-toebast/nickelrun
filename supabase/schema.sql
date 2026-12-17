-- NickelRun: één rij per gebruiker. Plak dit in Supabase > SQL Editor en klik Run.
create table if not exists public.nr_data (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.nr_data enable row level security;

-- Iedereen ziet en wijzigt alleen de eigen rij.
drop policy if exists "eigen rij lezen"     on public.nr_data;
drop policy if exists "eigen rij toevoegen" on public.nr_data;
drop policy if exists "eigen rij wijzigen"  on public.nr_data;
drop policy if exists "eigen rij wissen"    on public.nr_data;

create policy "eigen rij lezen"     on public.nr_data for select using (auth.uid() = user_id);
create policy "eigen rij toevoegen" on public.nr_data for insert with check (auth.uid() = user_id);
create policy "eigen rij wijzigen"  on public.nr_data for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "eigen rij wissen"    on public.nr_data for delete using (auth.uid() = user_id);

-- Zonder inloggen geen toegang.
revoke all on public.nr_data from anon;
grant select, insert, update, delete on public.nr_data to authenticated;
