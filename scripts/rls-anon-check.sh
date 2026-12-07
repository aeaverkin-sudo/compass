#!/bin/bash
set -euo pipefail
export PATH="/opt/homebrew/opt/postgresql@16/bin:$PATH"
DB=compass_rls_test
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

psql -v ON_ERROR_STOP=1 -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname='$DB' and pid <> pg_backend_pid();" >/dev/null
dropdb --if-exists "$DB"
createdb "$DB"

psql -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/scripts/rls-anon-harness.sql" >/dev/null
psql -v ON_ERROR_STOP=1 -d "$DB" -c "grant authenticated to \"$(whoami)\";" >/dev/null

echo "== baseline policies =="
BEFORE=$(psql -d "$DB" -Atc "select count(*) from pg_policies where schemaname='public'")
echo "$BEFORE"
psql -d "$DB" -Atc "select relname||':'||c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and relname in ('attachments','card_items','cards','connections','external_contacts','items','profiles') order by 1"

echo "== apply migration =="
psql -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/docs/phaseN-block-anonymous-rls.sql" >/dev/null
psql -d "$DB" -Atc "select count(*) from pg_policies where schemaname='public' and policyname='reject anonymous sessions'"

as_user() {
  local uid="$1" anon="$2" sql="$3"
  local claims
  claims=$(printf '{"sub":"%s","role":"authenticated","is_anonymous":%s}' "$uid" "$anon")
  psql -v ON_ERROR_STOP=1 -d "$DB" -At -c "
begin;
do \$\$ begin
  perform set_config('request.jwt.claims', '$claims', true);
end \$\$;
set local role authenticated;
$sql
commit;
" | awk '/^[0-9a-fA-F-]+$/ { print }'
}

OWNER=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa
OTHER=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb
ANON=cccccccc-cccc-4ccc-8ccc-cccccccccccc

echo "== owner read/update own =="
OWN_CARDS=$(as_user "$OWNER" false "select count(*) from public.cards;")
OWN_UPD=$(as_user "$OWNER" false "update public.cards set id=id where owner_id='$OWNER' returning 1;")
echo "own_cards=$OWN_CARDS own_upd_rows=$OWN_UPD"

echo "== owner cannot see stranger =="
STRANGER=$(as_user "$OWNER" false "select count(*) from public.cards where owner_id='$OTHER';")
echo "stranger_cards=$STRANGER"

echo "== anonymous blocked on own rows =="
ANON_READ=$(as_user "$ANON" true "select count(*) from public.cards;")
ANON_CONN=$(as_user "$ANON" true "select count(*) from public.connections;")
ANON_EXT=$(as_user "$ANON" true "select count(*) from public.external_contacts;")
ANON_UPD_RAW=$(as_user "$ANON" true "update public.cards set id=id where owner_id='$ANON' returning 1;")
ANON_UPD=$(printf '%s' "$ANON_UPD_RAW" | awk 'NF{c++} END{print c+0}')
echo "anon_cards=$ANON_READ anon_connections=$ANON_CONN anon_contacts=$ANON_EXT anon_upd_rows=$ANON_UPD"

echo "== missing is_anonymous claim also blocked =="
MISSING=$(psql -v ON_ERROR_STOP=1 -d "$DB" -At -c "
begin;
do \$\$ begin
  perform set_config('request.jwt.claims', '{\"sub\":\"$OWNER\",\"role\":\"authenticated\"}', true);
end \$\$;
set local role authenticated;
select count(*) from public.cards;
commit;
" | awk '/^[0-9a-fA-F-]+$/ { print; exit }')
echo "missing_claim_cards=$MISSING"

echo "== service path still sees all (no JWT role change) =="
ADMIN=$(psql -d "$DB" -Atc "select count(*) from public.cards;")
echo "admin_cards=$ADMIN"

echo "== signed-in connect insert =="
INS=$(as_user "$OWNER" false "insert into public.connections(id, owner_id) values ('a4000000-0000-4000-8000-000000000099','$OWNER') returning id;")
echo "connect_insert=$INS"

echo "== rollback =="
psql -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/docs/phaseN-block-anonymous-rls.rollback.sql" >/dev/null
AFTER=$(psql -d "$DB" -Atc "select count(*) from pg_policies where schemaname='public'")
REJECT=$(psql -d "$DB" -Atc "select count(*) from pg_policies where policyname='reject anonymous sessions'")
ANON_AFTER=$(as_user "$ANON" true "select count(*) from public.cards;")
echo "policies_before=$BEFORE policies_after=$AFTER reject_left=$REJECT anon_cards_after_rollback=$ANON_AFTER"

fail=0
[ "$OWN_CARDS" = "1" ] || { echo "fail own_cards=$OWN_CARDS"; fail=1; }
[ "$OWN_UPD" = "1" ] || { echo "fail own_upd=$OWN_UPD"; fail=1; }
[ "$STRANGER" = "0" ] || { echo "fail stranger=$STRANGER"; fail=1; }
[ "$ANON_READ" = "0" ] || { echo "fail anon_read=$ANON_READ"; fail=1; }
[ "$ANON_CONN" = "0" ] || { echo "fail anon_conn=$ANON_CONN"; fail=1; }
[ "$ANON_EXT" = "0" ] || { echo "fail anon_ext=$ANON_EXT"; fail=1; }
[ "$ANON_UPD" = "0" ] || { echo "fail anon_upd=$ANON_UPD"; fail=1; }
[ "$MISSING" = "0" ] || { echo "fail missing=$MISSING"; fail=1; }
[ "$ADMIN" = "3" ] || { echo "fail admin=$ADMIN"; fail=1; }
[ "$BEFORE" = "$AFTER" ] || { echo "fail policy count $BEFORE->$AFTER"; fail=1; }
[ "$REJECT" = "0" ] || { echo "fail reject left=$REJECT"; fail=1; }
[ "$ANON_AFTER" = "1" ] || { echo "fail anon after rollback=$ANON_AFTER"; fail=1; }
[ "$INS" = "a4000000-0000-4000-8000-000000000099" ] || { echo "fail connect=$INS"; fail=1; }

if [ "$fail" = "0" ]; then
  echo "RESULT=PASS"
else
  echo "RESULT=FAIL"
  exit 1
fi
