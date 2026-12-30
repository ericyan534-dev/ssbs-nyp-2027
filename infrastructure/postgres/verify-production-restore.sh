#!/bin/sh
# Run on the production VPS. Scratch data is reachable only inside its container.
set -eu
umask 077
cd /opt/ssbs-nyp
primary=$(docker compose ps -q postgres)
test -n "$primary"
image=$(docker inspect --format '{{.Image}}' "$primary")
repo=/var/lib/ssbs-archive:/var/lib/pgbackrest:ro
config=/etc/ssbs-nyp/pgbackrest.conf:/etc/pgbackrest/pgbackrest.conf:ro
sql() {
  docker exec "$1" psql -X -U nyp -d nyp -Atq -v ON_ERROR_STOP=1 -c "$2"
}
latest=$(docker exec -u postgres "$primary" pgbackrest --stanza=nyp --output=json info |
  python3 -c 'import json,sys; print(json.load(sys.stdin)[0]["backup"][-1]["label"])')

# Keep this fixture-free. AccessShare locks do not interrupt checkout. Rerun during a
# quiet moment if actual purchases change the count between the query and marker.
counts='SELECT (SELECT count(*) FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL), (SELECT count(*) FROM public.people), (SELECT count(*) FROM public.orders), (SELECT count(*) FROM public.entries), (SELECT count(*) FROM public.slots WHERE redeemed IS NOT NULL)'
expected=$(sql "$primary" "$counts")
point=ssbs_drill_$(date -u +%Y%m%dT%H%M%SZ)_$$
marker=$(sql "$primary" "SELECT pg_create_restore_point('$point')")
sql "$primary" 'SELECT pg_switch_wal()' >/dev/null
docker exec -u postgres "$primary" pgbackrest --stanza=nyp check
start=$(date +%s)
volume=$(docker volume create)
scratch=
cleanup() {
  if [ -n "$scratch" ]; then docker rm -f "$scratch" >/dev/null; fi
  docker volume rm "$volume" >/dev/null
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
target=$volume:/var/lib/postgresql/data
docker run --rm --network none -v "$target" -v "$repo" -v "$config" \
  --entrypoint sh "$image" -euc 'chown postgres:postgres "$PGDATA"; chmod 700 "$PGDATA"; exec gosu postgres pgbackrest --stanza=nyp --type=name --set="$1" --target="$2" --target-action=pause restore' sh "$latest" "$point"
scratch=$(docker run -d --network none -v "$target" -v "$repo" -v "$config" "$image" \
  postgres -c archive_mode=off -c listen_addresses='')
for attempt in $(seq 1 300); do
  if [ "$(sql "$scratch" 'SELECT pg_is_in_recovery() AND pg_is_wal_replay_paused()' 2>/dev/null || true)" = t ]; then break; fi
  if [ "$(docker inspect -f '{{.State.Running}}' "$scratch")" != true ] || [ "$attempt" = 300 ]; then
    docker logs --tail 20 "$scratch" >&2
    exit 1
  fi
  sleep 1
done
test "$(sql "$scratch" "SELECT pg_last_wal_replay_lsn() >= '$marker'::pg_lsn")" = t
actual=$(sql "$scratch" "$counts")
if [ "$actual" != "$expected" ]; then
  printf 'Count comparison failed. Source before marker %s, restored at marker %s.\n' "$expected" "$actual" >&2
  exit 1
fi
printf 'Verified backup %s, post-backup WAL marker %s at %s, migrations|people|orders|entries|redeemed %s, restore %ss.\n' \
  "$latest" "$point" "$marker" "$actual" "$(($(date +%s)-start))"
# Record a verified drill only after the restored marker and all counts match.
docker exec -i "$primary" psql -X -U nyp -d nyp -q -v ON_ERROR_STOP=1 \
  -v backup_label="$latest" -v duration="$(($(date +%s)-start))" <<'SQL'
INSERT INTO audit(at,actor,action,detail)
VALUES ((extract(epoch from clock_timestamp())*1000)::bigint,'vps','backup.restore_verified',
  jsonb_build_object('backup', :'backup_label'::text,'seconds', :'duration'::integer));
SQL
