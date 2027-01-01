#!/bin/sh
set -eu
umask 077
base=${SKY_BACKUPS:-/backups}
hours=${SKY_BACKUP_HOURS:-24}
days=${SKY_RETENTION:-7}
weeks=${SKY_WEEKLY:-0}
months=${SKY_MONTHLY:-0}
at=${SKY_BACKUP_TIME:-}
zone=${SKY_BACKUP_TZ:-UTC}
for n in "$weeks" "$months"; do
    case "$n" in ''|*[!0-9]*|0?*) echo "Expected nonnegative integer" >&2; exit 2;; esac
    [ "$n" -le 120 ] || exit 2
done
if [ -n "$at" ]; then
    case "$at" in [01][0-9]:[0-5][0-9]|2[0-3]:[0-5][0-9]) :;; *) echo 'Expected local HH:MM' >&2; exit 2;; esac
    case "$zone" in /*|*..*|*[!a-zA-Z0-9_/+-]*) exit 2;; esac
    [ -f "/usr/share/zoneinfo/$zone" ] || { echo 'Unknown IANA zone' >&2; exit 2; }
fi
for n in "$hours" "$days"; do
    case "$n" in ''|*[!0-9]*|0*) echo "Expected positive integer" >&2; exit 2;; esac
    [ "$n" -le 3650 ] || exit 2
done
next_time() {
    # One run per local date. Skip nonexistent wall times in a spring DST gap.
    now=$1
    local_day=$(TZ="$zone" date -d "@$now" +%F)
    for extra in 0 1 2; do
        day=$(date -u -d "$local_day +$extra days" +%F)
        if selected=$(TZ="$zone" date -d "$day $at" +%s 2>/dev/null) && [ "$selected" -gt "$now" ]; then
            echo "$selected"
            return
        fi
    done
    return 1
}
rotate() {
    # File timestamps use UTC. Keep the newest checked dump of each distinct
    # week/month in addition to everything within the ordinary retention.
    mode=$1
    floor=$(($(date +%s)-days*86400))
    first=yes
    nw=0
    nm=0
    wprev=''
    mprev=''
    for name in $(find "$base" -maxdepth 1 -type f -printf '%f\n' |
        LC_ALL=C grep -E '^skyshelf-[0-9]{8}-[0-9]{6}-[A-Za-z0-9]{8}\.dump$' | LC_ALL=C sort -r)
    do
        entry="$base/$name"
        [ -f "$entry" ] && [ -f "$entry.counts" ] || continue
        point=$(stat -c '%Y' "$entry")
        week=$(date -u -d "@$point" +%G-%V)
        month=$(date -u -d "@$point" +%Y-%m)
        if [ "$week" != "$wprev" ]; then nw=$((nw+1)); wprev=$week; wk=yes; else wk=no; fi
        if [ "$month" != "$mprev" ]; then nm=$((nm+1)); mprev=$month; mo=yes; else mo=no; fi
        if [ "$first" = yes ] || [ "$entry" = "${target:-}" ] || [ "$point" -ge "$floor" ] ||
           { [ "$wk" = yes ] && [ "$nw" -le "$weeks" ]; } ||
           { [ "$mo" = yes ] && [ "$nm" -le "$months" ]; }; then
            [ "$mode" = apply ] || echo "keep $name"
        elif [ "$mode" = apply ]; then
            rm -f -- "$entry" "$entry.counts" "$entry.sha256"
        else
            echo "expire $name"
        fi
        first=no
    done
    return 0
}
case "${1:-}" in
    --rotation-plan) [ -d "$base" ] || exit 2; rotate plan; exit 0;;
    --next-time) [ -n "$at" ] || exit 2; next_time "${2:-$(date +%s)}"; exit 0;;
    --once|'') :;;
    *) echo 'Use --once, --next-time or --rotation-plan' >&2; exit 2;;
esac
mkdir -p "$base"
sql() { psql -X -v ON_ERROR_STOP=1 -At -d "$PGDATABASE" -c "$1"; }
cleanup() {
    if [ -n "$owned" ]; then dropdb --maintenance-db=postgres "$owned"; fi
    if [ -n "$temp" ]; then rm -f -- "$temp"; fi
}
dump() {
    stamp=$(date -u '+%Y%m%d-%H%M%S')
    sql "DELETE FROM uploads WHERE updated_at<now()-interval '24 hours'; DELETE FROM observers WHERE expires_at<=now()" >/dev/null
    size=$(sql 'SELECT pg_database_size(current_database())')
    avail=$(df -Pk "$base" | awk 'END {printf "%.0f",$4*1024}')
    required=$((size+size/5))
    printf 'Backup space forecast %s bytes, available %s bytes\n' "$required" "$avail"
    [ "$avail" -ge "$required" ] || { echo "Недостаточно места для копии" >&2; return 1; }
    owned=''
    temp=$(mktemp "$base/.pending.XXXXXXXX")
    trap cleanup EXIT
    pg_dump -Fc --no-owner --no-privileges -f "$temp" "$PGDATABASE"
    pg_restore --list "$temp" >/dev/null
    # Only a DB created successfully in this invocation can be dropped.
    testdb="sky_check_$(date +%s)_${temp##*.}"
    start=$(date +%s)
    createdb --maintenance-db=postgres "$testdb"
    owned=$testdb
    pg_restore --exit-on-error --single-transaction --no-owner --no-privileges -d "$owned" "$temp"
    restored() { psql -X -v ON_ERROR_STOP=1 -At -d "$owned" -c "$1"; }
    [ "$(restored 'SELECT count(*) FROM files f WHERE size<>(SELECT coalesce(sum(octet_length(data)),0) FROM file_chunks WHERE file_id=f.id)')" = 0 ]
    [ "$(restored "SELECT count(*) FROM flights WHERE jsonb_typeof(samples)<>'array' OR jsonb_array_length(samples)=0")" = 0 ]
    flights=$(restored 'SELECT count(*) FROM flights')
    files=$(restored 'SELECT count(*) FROM files')
    routes=$(restored 'SELECT count(*) FROM routes')
    duration=$(($(date +%s)-start))
    # Verify that the current migrations also apply to the isolated restore.
    schema=${SKY_SCHEMA:-/sky-schema.sql}
    if [ -f "$schema" ]; then
        migration_start=$(date +%s)
        psql -X -v ON_ERROR_STOP=1 --single-transaction -d "$owned" -f "$schema" >/dev/null
        [ "$(restored 'SELECT count(*) FROM flights')" = "$flights" ]
        [ "$(restored 'SELECT count(*) FROM files')" = "$files" ]
        [ "$(restored 'SELECT count(*) FROM routes')" = "$routes" ]
        printf 'Migration rehearsal took %s seconds, %s bytes after migration\n' \
            "$(($(date +%s)-migration_start))" "$(restored 'SELECT pg_database_size(current_database())')"
    fi
    dropdb --maintenance-db=postgres "$owned"
    owned=''
    target="$base/skyshelf-$stamp-${temp##*.}.dump"
    bytes=$(wc -c < "$temp")
    mv "$temp" "$target"
    temp=''
    trap - EXIT
    sql "INSERT INTO backup_checks(bytes,free_bytes,flight_count,file_count,route_count,dump_name,restore_s)
        VALUES ($bytes,$avail,$flights,$files,$routes,'${target##*/}',$duration)" >/dev/null
    printf 'files=%s\nflights=%s\nroutes=%s\n' "$files" "$flights" "$routes" > "$target.counts"
    sha256sum < "$target" | cut -d ' ' -f1 > "$target.sha256"
    if [ -n "${SKY_MIRROR:-}" ]; then
        [ -d "$SKY_MIRROR" ] && [ -w "$SKY_MIRROR" ] || return 1
        cp "$target" "$SKY_MIRROR/.${target##*/}.part"
        cmp -s "$target" "$SKY_MIRROR/.${target##*/}.part"
        cp "$target.counts" "$target.sha256" "$SKY_MIRROR/"
        mv "$SKY_MIRROR/.${target##*/}.part" "$SKY_MIRROR/${target##*/}"
    fi
    printf 'Backup ready %s (%s bytes, %s flights, %s files)\n' "$target" "$bytes" "$flights" "$files"
    rotate apply
}
if [ "${1:-}" = "--once" ]; then dump; exit 0; fi
while :; do
    if [ -n "$at" ]; then
        now=$(date +%s)
        deadline=$(next_time "$now")
        printf 'Next scheduled backup %s (%s)\n' "$(TZ="$zone" date -d "@$deadline" '+%F %T')" "$zone"
        sleep "$((deadline-now))" &
        wait "$!"
    fi
    dump
    if [ -z "$at" ]; then
        sleep "$((hours*3600))" &
        wait "$!"
    fi
done
