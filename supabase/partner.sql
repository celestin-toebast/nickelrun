-- NickelRun: berichten aan je partner en een gedeeld weekoverzicht.
-- Alleen deelnemers zien elkaars rijen; anonieme toegang is dicht.

create table if not exists public.nr_msgs (
  id bigint generated always as identity primary key,
  from_uid uuid not null default auth.uid() references auth.users(id) on delete cascade,
  from_email text not null,
  to_email text not null,
  body text not null check (char_length(body) between 1 and 400),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
alter table public.nr_msgs enable row level security;
create policy "msgs lezen" on public.nr_msgs for select to authenticated
  using (from_uid = auth.uid() or lower(to_email) = lower(auth.jwt()->>'email'));
create policy "msgs sturen" on public.nr_msgs for insert to authenticated
  with check (from_uid = auth.uid() and lower(from_email) = lower(auth.jwt()->>'email'));
create policy "msgs gelezen" on public.nr_msgs for update to authenticated
  using (lower(to_email) = lower(auth.jwt()->>'email')) with check (lower(to_email) = lower(auth.jwt()->>'email'));
create policy "msgs wissen" on public.nr_msgs for delete to authenticated
  using (from_uid = auth.uid());
revoke all on public.nr_msgs from anon, authenticated;
grant select, insert, delete on public.nr_msgs to authenticated;
grant update (read_at) on public.nr_msgs to authenticated;

create table if not exists public.nr_share (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  email text not null,
  partner_email text not null,
  name text,
  data jsonb,
  updated_at timestamptz not null default now()
);
alter table public.nr_share enable row level security;
create policy "share lezen" on public.nr_share for select to authenticated
  using (user_id = auth.uid() or lower(partner_email) = lower(auth.jwt()->>'email'));
create policy "share zetten" on public.nr_share for insert to authenticated
  with check (user_id = auth.uid() and lower(email) = lower(auth.jwt()->>'email'));
create policy "share bijwerken" on public.nr_share for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and lower(email) = lower(auth.jwt()->>'email'));
create policy "share wissen" on public.nr_share for delete to authenticated
  using (user_id = auth.uid());
revoke all on public.nr_share from anon, authenticated;
grant select, insert, update, delete on public.nr_share to authenticated;
