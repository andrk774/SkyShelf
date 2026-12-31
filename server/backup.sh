#!/bin/sh
set -eu
umask 077
base=${SKY_BACKUPS:-/backups}
hours=${SKY_BACKUP_HOURS:-24}
days=${SKY_RETENTION:-7}
for n in "$hours" "$days"; do
    case "$n" in ''|*[!0-9]*|0*) echo "Expected positive integer" >&2; exit 2;; esac
    [ "$n" -le 3650 ] || exit 2
done
mkdir -p "$base"
dump() {
    stamp=$(date -u '+%Y%m%d-%H%M%S')
    temp=$(mktemp "$base/.pending.XXXXXXXX")
    trap 'rm -f -- "$temp"' EXIT
    pg_dump -Fc --no-owner --no-privileges -f "$temp" "$PGDATABASE"
    pg_restore --list "$temp" >/dev/null
    target="$base/skyshelf-$stamp-${temp##*.}.dump"
    mv "$temp" "$target"
    trap - EXIT
    printf 'Backup ready %s\n' "$target"
    find "$base" -maxdepth 1 -type f -name 'skyshelf-????????-??????-????????.dump' -mmin "+$((days*1440))" -delete
}
while :; do
    dump
    if [ "${1:-}" = "--once" ]; then exit 0; fi
    sleep "$((hours*3600))" &
    wait "$!"
done
