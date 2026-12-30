#!/bin/sh
# Keep twelve recent hot snapshots on the venue host, one for each five-minute interval.
set -eu
umask 077
: "${VENUE_DB:?Set the active SQLite file}"
: "${VENUE_CHECKPOINTS:?Set the private backup directory}"
: "${NODE_BIN:=node}"
script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
mkdir -p "$VENUE_CHECKPOINTS"
work=$(mktemp -d "$VENUE_CHECKPOINTS/.checkpoint.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
"$NODE_BIN" --experimental-strip-types "$script_dir/venue-backup.ts" "$VENUE_DB" "$work/snapshot"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
dest="$VENUE_CHECKPOINTS/$stamp"
[ ! -e "$dest" ]
mv "$work/snapshot" "$dest"
# Consider only directories created by this script. Separate operator archives are retained.
cd "$VENUE_CHECKPOINTS"
set -- [0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z
while [ "$#" -gt 12 ]; do
 [ -d "$1" ] && [ -f "$1/venue.sqlite" ] && rm -rf -- "$1"
 shift
done
