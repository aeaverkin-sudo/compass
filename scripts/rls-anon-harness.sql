-- Isolated harness for docs/phaseN-block-anonymous-rls.sql
-- Mimics Supabase auth.uid() / auth.jwt() via request.jwt.claims.

create schema if not exists auth;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
$$;

create or replace function auth.jwt()
returns jsonb
language sql
stable
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;

do $$ begin
  create role authenticated nologin;
exception when duplicate_object then null;
end $$;

do $$ begin
  create role anon nologin;
exception when duplicate_object then null;
end $$;

grant usage on schema public to authenticated, anon;
grant usage on schema auth to authenticated, anon;

create table public.profiles (
  id uuid primary key
);

create table public.attachments (
  id uuid primary key,
  owner_id uuid not null
);

create table public.cards (
  id uuid primary key,
  owner_id uuid not null
);

create table public.items (
  id uuid primary key,
  owner_id uuid not null
);

create table public.card_items (
  id uuid primary key,
  card_id uuid not null references public.cards(id)
);

create table public.connections (
  id uuid primary key,
  owner_id uuid not null
);

create table public.external_contacts (
  id uuid primary key,
  owner_id uuid not null
);

alter table public.profiles enable row level security;
alter table public.attachments enable row level security;
alter table public.cards enable row level security;
alter table public.items enable row level security;
alter table public.card_items enable row level security;
alter table public.connections enable row level security;
alter table public.external_contacts enable row level security;

-- Local harness user owns the tables. Without FORCE, the owner bypasses RLS.
alter table public.profiles force row level security;
alter table public.attachments force row level security;
alter table public.cards force row level security;
alter table public.items force row level security;
alter table public.card_items force row level security;
alter table public.connections force row level security;
alter table public.external_contacts force row level security;

create policy "own profile" on public.profiles
  for all to public using (id = auth.uid()) with check (id = auth.uid());

create policy "own attachments" on public.attachments
  for all to public using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "own cards" on public.cards
  for all to public using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "own items" on public.items
  for all to public using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "own card_items" on public.card_items
  for all to public
  using (exists (select 1 from public.cards c where c.id = card_items.card_id and c.owner_id = auth.uid()))
  with check (exists (select 1 from public.cards c where c.id = card_items.card_id and c.owner_id = auth.uid()));

create policy "own connections" on public.connections
  for select to public using (owner_id = auth.uid());
create policy "insert own connection" on public.connections
  for insert to public with check (owner_id = auth.uid());
create policy "update own connection" on public.connections
  for update to public using (owner_id = auth.uid());
create policy "delete own connection" on public.connections
  for delete to public using (owner_id = auth.uid());

create policy "own external contacts" on public.external_contacts
  for select to public using (owner_id = auth.uid());
create policy "insert own external contact" on public.external_contacts
  for insert to public with check (owner_id = auth.uid());
create policy "update own external contact" on public.external_contacts
  for update to public using (owner_id = auth.uid());
create policy "delete own external contact" on public.external_contacts
  for delete to public using (owner_id = auth.uid());

grant select, insert, update, delete on all tables in schema public to authenticated, anon;

-- Owner A, stranger B, anonymous C (same uid pattern as a leftover guest).
insert into public.profiles(id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc');

insert into public.cards(id, owner_id) values
  ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('22222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  ('33333333-3333-4333-8333-333333333333', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc');

insert into public.items(id, owner_id) values
  ('a1000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('b1000000-0000-4000-8000-000000000001', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  ('c1000000-0000-4000-8000-000000000001', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc');

insert into public.attachments(id, owner_id) values
  ('a2000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('b2000000-0000-4000-8000-000000000001', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  ('c2000000-0000-4000-8000-000000000001', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc');

insert into public.card_items(id, card_id) values
  ('a3000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111'),
  ('b3000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222'),
  ('c3000000-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333');

insert into public.connections(id, owner_id) values
  ('a4000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('b4000000-0000-4000-8000-000000000001', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  ('c4000000-0000-4000-8000-000000000001', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc');

insert into public.external_contacts(id, owner_id) values
  ('a5000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('b5000000-0000-4000-8000-000000000001', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  ('c5000000-0000-4000-8000-000000000001', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc');
