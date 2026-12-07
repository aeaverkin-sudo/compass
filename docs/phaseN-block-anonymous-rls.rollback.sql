-- Undo docs/phaseN-block-anonymous-rls.sql
-- Drops only the restrictive anonymous block. Ownership policies stay.

drop policy if exists "reject anonymous sessions" on public.attachments;
drop policy if exists "reject anonymous sessions" on public.card_items;
drop policy if exists "reject anonymous sessions" on public.cards;
drop policy if exists "reject anonymous sessions" on public.connections;
drop policy if exists "reject anonymous sessions" on public.external_contacts;
drop policy if exists "reject anonymous sessions" on public.items;
drop policy if exists "reject anonymous sessions" on public.profiles;
