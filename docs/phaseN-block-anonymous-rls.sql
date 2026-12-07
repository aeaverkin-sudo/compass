-- Block anonymous Supabase sessions on owner tables.
-- Keeps every existing ownership policy. Adds one RESTRICTIVE rule per table.
-- Roles and rows are not changed.
--
-- Anonymous JWT still has role authenticated and its own auth.uid(), so
-- owner_id = auth.uid() alone is not enough:
-- https://supabase.com/docs/guides/auth/auth-anonymous
--
-- RLS is already on for all seven tables (phase1 / phaseN0 / phaseN-external-contacts
-- and confirmed by live policies). This file does not call ENABLE ROW LEVEL SECURITY,
-- so the rollback fully restores the prior policy set.
--
-- Access only when the JWT claim is explicitly false.
-- Run by hand after review. Pair: docs/phaseN-block-anonymous-rls.rollback.sql

create policy "reject anonymous sessions"
  on public.attachments
  as restrictive
  for all
  to authenticated
  using ((auth.jwt() ->> 'is_anonymous')::boolean = false)
  with check ((auth.jwt() ->> 'is_anonymous')::boolean = false);

create policy "reject anonymous sessions"
  on public.card_items
  as restrictive
  for all
  to authenticated
  using ((auth.jwt() ->> 'is_anonymous')::boolean = false)
  with check ((auth.jwt() ->> 'is_anonymous')::boolean = false);

create policy "reject anonymous sessions"
  on public.cards
  as restrictive
  for all
  to authenticated
  using ((auth.jwt() ->> 'is_anonymous')::boolean = false)
  with check ((auth.jwt() ->> 'is_anonymous')::boolean = false);

create policy "reject anonymous sessions"
  on public.connections
  as restrictive
  for all
  to authenticated
  using ((auth.jwt() ->> 'is_anonymous')::boolean = false)
  with check ((auth.jwt() ->> 'is_anonymous')::boolean = false);

create policy "reject anonymous sessions"
  on public.external_contacts
  as restrictive
  for all
  to authenticated
  using ((auth.jwt() ->> 'is_anonymous')::boolean = false)
  with check ((auth.jwt() ->> 'is_anonymous')::boolean = false);

create policy "reject anonymous sessions"
  on public.items
  as restrictive
  for all
  to authenticated
  using ((auth.jwt() ->> 'is_anonymous')::boolean = false)
  with check ((auth.jwt() ->> 'is_anonymous')::boolean = false);

create policy "reject anonymous sessions"
  on public.profiles
  as restrictive
  for all
  to authenticated
  using ((auth.jwt() ->> 'is_anonymous')::boolean = false)
  with check ((auth.jwt() ->> 'is_anonymous')::boolean = false);

-- After apply, confirm:
-- select tablename, policyname, permissive, cmd, roles, qual, with_check
-- from pg_policies
-- where schemaname = 'public'
--   and policyname = 'reject anonymous sessions'
-- order by tablename;
