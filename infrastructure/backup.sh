#!/bin/sh
set -eu
: "${DATABASE_URL:?Set the source database connection}"
: "${BACKUP_BUCKET_URI:?Set an s3 URI for the private backup bucket}"
: "${AGE_RECIPIENT:?Set the operations backup public recipient}"
umask 077
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
stamp=$(date -u +%Y%m%dT%H%M%SZ)
pg_dump --format=custom --file="$dir/central.dump" "$DATABASE_URL"
pg_restore --list "$dir/central.dump" > "$dir/archive.list"
age --recipient "$AGE_RECIPIENT" --output "$dir/$stamp.dump.age" "$dir/central.dump"
aws s3 cp "$dir/$stamp.dump.age" "$BACKUP_BUCKET_URI/$stamp.dump.age" --only-show-errors
