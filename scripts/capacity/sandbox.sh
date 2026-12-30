#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
name=$(basename "$PWD")
[[ "$name" =~ ^campus-practice-[0-9]+T[0-9]+Z$ ]]
db="$name-pg"
image=$(docker inspect -f '{{.Image}}' ssbs-nyp-api-1)
pgimage=$(docker inspect -f '{{.Image}}' ssbs-nyp-postgres-1)
root=/opt/ssbs-web-releases/20261128T162355Z/export
key=$(openssl rand -hex 24)
docker run -d --name "$db" --network none --memory=1300m --cpus=1.7 --tmpfs /var/lib/postgresql/data:size=750m -e POSTGRES_USER=qa -e POSTGRES_PASSWORD="$key" "$pgimage" >/dev/null
trap 'docker rm -fv "$db" >/dev/null' EXIT
for i in {1..35};do if docker exec "$db" pg_isready -U qa -h 127.0.0.1 -d postgres >/dev/null;then break;fi;sleep 1;done
for i in $(seq 1 "${1:-3}");do
  echo "Run $i"
  test "$(awk '/MemAvailable/ {print $2}' /proc/meminfo)" -gt 2500000
  docker run --rm --name "$name-load" --network container:"$db" --cpus=1.7 --memory=1300m -v "$root:/app/dist:ro" -v "$PWD/scripts/capacity:/app/scripts/capacity:ro" -e MIXED_SECONDS="${MIXED_SECONDS:-}" -e NODE_ENV=test -e NYP_REHEARSAL_DATABASE_URL="postgresql://qa:$key@127.0.0.1/postgres" -e REHEARSAL_USERS="${USERS_TO_TEST:-300}" -e STAFF_LOAD="${STAFF_LOAD:-4}" "$image" node --experimental-strip-types scripts/capacity/commerce.mjs
  sleep 2
done
