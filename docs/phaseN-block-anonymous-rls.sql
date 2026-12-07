-- Block anonymous Supabase sessions on owner tables.
-- Keeps every existing ownership policy. Adds one RESTRICTIVE rule per table.
-- Roles and rows are not changed.
--
-- Anonymous JWT still has role authenticated and its own auth.uid(), so
-- owner_id = auth.uid() alone is not enough:
-- https://supabase.com/docs/guides/auth/auth-anonymous
--
-- Run by hand after review. Pair: docs/phaseN-block-anonymous-rls.rollback.sql

alter table public.attachments enable row level security;
alter table public.card_items enable row level security;
alter table public.cards enable row level security;
alter table public.connections enable row level security;
alter table public.external_contacts enable row level security;
alter table public.items enable row level security;
alter table public.profiles enable row level security;

-- Pass when the claim is missing or false. Fail only when is_anonymous is true.
create policy "reject anonymous sessions"
  on public.attachments
  as restrictive
  for all
  to authenticated
  using (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);

create policy "reject anonymous sessions"
  on public.card_items
  as restrictive
  for all
  to authenticated
  using (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);

create policy "reject anonymous sessions"
  on public.cards
  as restrictive
  for all
  to authenticated
  using (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);

create policy "reject anonymous sessions"
  on public.connections
  as restrictive
  for all
  to authenticated
  using (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);

create policy "reject anonymous sessions"
  on public.external_contacts
  as restrictive
  for all
  to authenticated
  using (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);

create policy "reject anonymous sessions"
  on public.items
  as restrictive
  for all
  to authenticated
  using (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);

create policy "reject anonymous sessions"
  on public.profiles
  as restrictive
  for all
  to authenticated
  using (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false)
  with check (coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false);

-- After apply, confirm:
-- select tablename, policyname, permissive, cmd, roles, qual, with_check
-- from pg_policies
-- where schemaname = 'public'
--   and policyname = 'reject anonymous sessions'
-- order by tablename;
