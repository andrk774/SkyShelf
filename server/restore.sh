#!/bin/sh
# Only restore a trusted archive into a fresh database, never overwrite an existing one.
set -eu
base=${SKY_BACKUPS:-/backups}
file=${1:?Pass the backup filename}
case "$file" in */*|.*) exit 2;; *.dump) :;; *) exit 2;; esac
target="sky_recovered_$(date -u '+%Y%m%d_%H%M%S')"
if [ -f "$base/$file.sha256" ]; then
    actual=$(sha256sum < "$base/$file" | cut -d ' ' -f1)
    [ "$actual" = "$(cat "$base/$file.sha256")" ] || { echo "Контрольная сумма дампа отличается" >&2; exit 1; }
fi
pg_restore --list "$base/$file" >/dev/null
createdb "$target"
# Only remove the new database if verification fails in this script.
trap 'dropdb --maintenance-db=postgres "$target"' EXIT
pg_restore --exit-on-error --single-transaction --no-owner --no-privileges -d "$target" "$base/$file"
psql -X -v ON_ERROR_STOP=1 -d "$target" -c "TRUNCATE sessions, invitations CASCADE; DO \$\$ BEGIN IF to_regclass('handoffs') IS NOT NULL THEN TRUNCATE handoffs; END IF; IF to_regclass('passkey_challenges') IS NOT NULL THEN TRUNCATE passkey_challenges; END IF; IF to_regclass('passkeys') IS NOT NULL THEN TRUNCATE passkeys; END IF; IF to_regclass('uploads') IS NOT NULL THEN TRUNCATE uploads CASCADE; END IF; IF to_regclass('observers') IS NOT NULL THEN TRUNCATE observers; END IF; END \$\$; SELECT count(*) AS flight_count FROM flights; SELECT count(*) AS file_count FROM files;"
if [ -f "$base/$file.counts" ]; then
    actual=$(psql -X -At -v ON_ERROR_STOP=1 -d "$target" -c "SELECT 'files='||count(*) FROM files; SELECT 'flights='||count(*) FROM flights; SELECT 'routes='||count(*) FROM routes;")
    [ "$actual" = "$(cat "$base/$file.counts")" ] || { echo "Набор данных не совпал с ведомостью" >&2; exit 1; }
    echo "Количество записей совпадает с ведомостью"
fi
trap - EXIT
printf 'SKY_DB=%s\n' "$target"
