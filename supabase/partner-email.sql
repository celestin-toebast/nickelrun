-- NickelRun: bij delen moet je e-mailadres echt van jou zijn. Plak dit in Supabase > SQL Editor en klik Run.
-- Past alleen de twee regels aan; gegevens blijven staan. Nog een keer uitvoeren kan geen kwaad.
begin;
alter policy "share zetten" on public.nr_share
  with check (user_id = auth.uid() and lower(email) = lower(auth.jwt()->>'email'));
alter policy "share bijwerken" on public.nr_share
  with check (user_id = auth.uid() and lower(email) = lower(auth.jwt()->>'email'));
commit;
