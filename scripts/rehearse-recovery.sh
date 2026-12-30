#!/bin/sh
# Exercise encrypted base backup and point-in-time WAL recovery in scratch Docker volumes.
# Set DOCKER_CONTEXT to choose an engine. No published ports or live configuration.
set -eu
umask 077
scratch=$(mktemp -d "${TMPDIR:-/tmp}/nyp-restore.XXXXXX")
project=nyp-restore-$(date +%s)-$$
network=none
objectstore=$project-store
source_db=$project-source
recovered_db=$project-recovery
config_vol=$project-config
archive=$project-archive
source_data=$project-source-data
restored_data=$project-restored-data
image=${NYP_ARCHIVE_IMAGE:-ssbs-nyp-postgres:17-archive}
cleanup() {
  docker rm -f "$source_db" "$recovered_db" "$objectstore" >/dev/null 2>&1 || :
  docker volume rm "$source_data" "$restored_data" "$archive" "$config_vol" >/dev/null 2>&1 || :
  if [ "$network" != none ]; then docker network rm "$network" >/dev/null 2>&1 || :; fi
  rm -rf "$scratch"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
cat >"$scratch/pgbackrest.conf" <<CONF
[nyp]
pg1-path=/var/lib/postgresql/data
pg1-user=nyp
[global]
repo1-path=/repo
repo1-cipher-type=aes-256-cbc
repo1-cipher-pass=$(openssl rand -hex 32)
repo1-retention-full=2
start-fast=y
CONF
if [ "${NYP_S3_REHEARSAL:-0}" = 1 ]; then
  network=$project-net
  docker network create --internal "$network" >/dev/null
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=store -addext 'subjectAltName=DNS:store' -keyout "$scratch/key.pem" -out "$scratch/ca.pem" >/dev/null 2>&1
  mkdir "$scratch/s3"
  npm install --prefix "$scratch/s3" --no-audit --no-fund s3rver@3.7.1 >/dev/null
  cat > "$scratch/s3/server.cjs" <<'NODE'
const fs=require('node:fs'), S3=require('s3rver');
new S3({address:'0.0.0.0',port:9443,directory:'/tmp/object-data',key:fs.readFileSync('/tmp/qa-key.pem'),cert:fs.readFileSync('/tmp/qa-cert.pem'),vhostBuckets:false,silent:true,configureBuckets:[{name:'nyp-backups'}]}).run().catch(error=>{console.error(error.message);process.exitCode=1});
NODE
  docker create --network "$network" --network-alias store --name "$objectstore" node:22.20.0-bookworm-slim node /tmp/s3/server.cjs >/dev/null
  docker cp "$scratch/s3/." "$objectstore:/tmp/s3"
  docker cp "$scratch/key.pem" "$objectstore:/tmp/qa-key.pem"
  docker cp "$scratch/ca.pem" "$objectstore:/tmp/qa-cert.pem"
  docker start "$objectstore" >/dev/null
  # Credentials below are specific to the local emulator on this isolated network.
  cat >> "$scratch/pgbackrest.conf" <<'S3CONF'
repo1-type=s3
repo1-s3-endpoint=store
repo1-s3-region=us-east-1
repo1-s3-bucket=nyp-backups
repo1-s3-uri-style=path
repo1-s3-key=S3RVER
repo1-s3-key-secret=S3RVER
repo1-storage-port=9443
repo1-storage-ca-file=/etc/pgbackrest/ca.pem
S3CONF
fi
config="$config_vol:/etc/pgbackrest:ro"
for volume in "$source_data" "$restored_data" "$archive" "$config_vol"; do docker volume create "$volume" >/dev/null; done
docker run --rm -i --network none -v "$config_vol:/cfg" --entrypoint sh "$image" -euc 'umask 077; cat >/cfg/pgbackrest.conf; chown postgres:postgres /cfg/pgbackrest.conf' <"$scratch/pgbackrest.conf"
if [ "$network" != none ]; then
  docker run --rm -i --network none -v "$config_vol:/cfg" --entrypoint sh "$image" -euc 'cat >/cfg/ca.pem; chmod 644 /cfg/ca.pem' <"$scratch/ca.pem"
fi
docker run -d --name "$source_db" --network "$network" -e POSTGRES_USER=nyp -e POSTGRES_DB=nyp \
  -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" -v "$source_data:/var/lib/postgresql/data" \
  -v "$archive:/repo" -v "$config" "$image" postgres -c archive_mode=on \
  -c 'archive_command=pgbackrest --stanza=nyp archive-push %p' -c archive_timeout=300 >/dev/null
wait_postgres() {
  for n in $(seq 1 90); do
    if docker exec "$1" pg_isready -h 127.0.0.1 -U nyp -d nyp >/dev/null; then return; fi
    sleep 1
  done
  docker logs --tail 12 "$1"; exit 1
}
wait_postgres "$source_db"
docker exec "$source_db" chown postgres:postgres /repo
backrest() { docker exec -u postgres "$source_db" pgbackrest --stanza=nyp "$@"; }
sql() { docker exec "$1" psql -U nyp -d nyp -v ON_ERROR_STOP=1 -Atqc "$2"; }
backrest stanza-create
backrest check
sql "$source_db" 'CREATE TABLE recovery_marker(id int PRIMARY KEY); INSERT INTO recovery_marker VALUES(1);'
backrest --type=full backup
sql "$source_db" 'INSERT INTO recovery_marker VALUES(2);'
sql "$source_db" "SELECT pg_create_restore_point('nyp_release_drill')" >/dev/null
sql "$source_db" 'INSERT INTO recovery_marker VALUES(3); SELECT pg_switch_wal()' >/dev/null
backrest check
backrest info
start=$(date +%s)
docker stop "$source_db" >/dev/null
docker run --rm --network "$network" -v "$restored_data:/var/lib/postgresql/data" -v "$archive:/repo" -v "$config" \
  --entrypoint sh "$image" -euc 'chown postgres:postgres "$PGDATA"; chmod 700 "$PGDATA"; exec gosu postgres pgbackrest --stanza=nyp --type=name --target=nyp_release_drill --target-action=promote restore'
docker run -d --name "$recovered_db" --network "$network" -v "$restored_data:/var/lib/postgresql/data" \
  -v "$archive:/repo" -v "$config" "$image" postgres -c archive_mode=off >/dev/null
wait_postgres "$recovered_db"
rows=$(sql "$recovered_db" "SELECT string_agg(id::text,',' ORDER BY id) FROM recovery_marker")
test "$rows" = '1,2'
printf 'Verified encrypted base backup plus WAL restore. Recovered rows %s at named target, excluded row 3; isolated restore took %s seconds.\n' "$rows" "$(($(date +%s)-start))"
