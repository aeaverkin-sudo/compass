-- ============================================================
-- Compass — external contact: a contact line is enough, the name may be empty
-- Supabase → SQL Editor → New query.
-- Paste the CONTENTS of this file. Safe to run again.
--
-- The app does not apply this file. Until it runs, Save of a
-- contact with no name is refused by the database.
-- ============================================================

alter table public.external_contacts
  drop constraint if exists external_contacts_name_present;
