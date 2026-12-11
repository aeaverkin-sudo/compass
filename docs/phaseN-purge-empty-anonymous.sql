-- ============================================================
-- Compass — delete an empty anonymous account under a row lock
-- Supabase → SQL Editor → New query.
-- Paste the CONTENTS of this file (Cmd+A, Cmd+C), not the file name.
-- Run once. Safe to run again.
--
-- The app does not apply this file. Until it runs, compass-purge
-- skips these accounts and deletes none of them.
--
-- One call locks the auth user, checks again, and deletes only if
-- the user is still an anonymous account older than 48 hours with
-- no email, no phone, no other sign-in, no user data, and no file.
-- A real account is not deleted.
--
-- If the other transaction commits first, this function sees the
-- change after it takes the lock and leaves the account in place.
-- If this function takes the locks first, the later write waits.
-- After the delete commits, that write fails. It is not saved.
--
-- Files live in four buckets:
--   card-attachments and contact-files are named {userId}/...
--   transfer-assets is named {transferId}/{fileId}
--   event-posters is named {eventId}.png
-- The last two are not named by the user. Their rows are the hold:
-- attachments.owner_id and events.owner_id, both checked under the
-- same lock. A storage upload does not take that lock.
-- ============================================================

begin;

create or replace function public.purge_empty_anonymous(target uuid)
returns text
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  anon_flag boolean;
  mail text;
  phone_number text;
  created timestamptz;
  prof jsonb;
  key text;
  value jsonb;
  probe record;
  held integer;
  files integer;
begin
  select u.is_anonymous, u.email, u.phone, u.created_at
    into anon_flag, mail, phone_number, created
  from auth.users as u
  where u.id = target
  for update;

  if not found then
    return 'missing';
  end if;
  if anon_flag is not true then
    return 'not-anonymous';
  end if;
  if created is null then
    return 'unread';
  end if;
  if created >= pg_catalog.now() - interval '48 hours' then
    return 'too-new';
  end if;
  if btrim(coalesce(mail, '')) <> '' or btrim(coalesce(phone_number, '')) <> '' then
    return 'has-data';
  end if;
  if exists (
    select 1
    from auth.identities
    where user_id = target
      and provider is distinct from 'anonymous'
  ) then
    return 'has-data';
  end if;

  select to_jsonb(p) into prof
  from public.profiles as p
  where p.id = target
  for update;

  if prof is not null then
    for key, value in select * from jsonb_each(prof)
    loop
      if key in ('id', 'created_at') or value = 'null'::jsonb then
        continue;
      end if;
      if key = 'plan' and value = '"free"'::jsonb then
        continue;
      end if;
      if key = 'event_trial' and value = 'false'::jsonb then
        continue;
      end if;
      if key = 'accept_share_back' and value = 'true'::jsonb then
        continue;
      end if;
      if key = 'welcome_token_active' and value = 'true'::jsonb then
        continue;
      end if;
      return 'has-data';
    end loop;
  end if;

  for probe in
    select *
    from (
      values
        ('public.cards', 'owner_id'),
        ('public.items', 'owner_id'),
        ('public.attachments', 'owner_id'),
        ('public.external_contacts', 'owner_id'),
        ('public.connections', 'owner_id'),
        ('public.connections', 'saved_owner_id'),
        ('public.note_receipts', 'user_id'),
        ('public.consents', 'user_id'),
        ('public.pending_email_signups', 'user_id'),
        ('public.email_history', 'user_id'),
        ('public.events', 'owner_id'),
        ('public.event_registrations', 'user_id'),
        ('public.event_registrations', 'checked_in_by'),
        ('public.event_team', 'user_id'),
        ('public.event_manager_invites', 'created_by'),
        ('public.event_manager_invites', 'used_by'),
        ('public.event_guest_lists', 'created_by'),
        ('public.event_guests', 'user_id'),
        ('public.wallet_pass_devices', 'owner_id'),
        ('public.card_tombstones', 'owner_id'),
        ('public.card_stats_resets', 'owner_id'),
        ('public.product_daily_counts', 'owner_id'),
        ('public.product_count_objections', 'owner_id')
    ) as checks(rel, col)
  loop
    begin
      execute format('select count(*)::integer from %s where %I = $1', probe.rel, probe.col)
        into held
        using target;
    exception
      when undefined_table or undefined_column or insufficient_privilege then
        return 'unread';
    end;
    if held > 0 then
      return 'has-data';
    end if;
  end loop;

  begin
    select count(*)::integer into files
    from storage.objects
    where bucket_id in ('card-attachments', 'contact-files')
      and (name = target::text or name like target::text || '/%');
  exception
    when undefined_table or insufficient_privilege then
      return 'unread';
  end;
  if files > 0 then
    return 'has-data';
  end if;

  delete from auth.users
  where id = target
    and is_anonymous is true;
  if not found then
    return 'not-anonymous';
  end if;
  return 'deleted';
end;
$$;

revoke all on function public.purge_empty_anonymous(uuid) from public, anon, authenticated;
grant execute on function public.purge_empty_anonymous(uuid) to service_role;

commit;
