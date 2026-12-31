#!/bin/sh
# Only restore a trusted archive into a fresh database, never overwrite an existing one.
set -eu
base=${SKY_BACKUPS:-/backups}
file=${1:?Pass the backup filename}
case "$file" in */*|.*) exit 2;; *.dump) :;; *) exit 2;; esac
target="sky_recovered_$(date -u '+%Y%m%d_%H%M%S')"
pg_restore --list "$base/$file" >/dev/null
createdb "$target"
pg_restore --exit-on-error --single-transaction --no-owner --no-privileges -d "$target" "$base/$file"
psql -X -v ON_ERROR_STOP=1 -d "$target" -c 'TRUNCATE sessions, invitations; SELECT count(*) AS flight_count FROM flights; SELECT count(*) AS file_count FROM files;'
printf 'SKY_DB=%s\n' "$target"
