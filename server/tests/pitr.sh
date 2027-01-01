#!/usr/bin/env bash
# A disposable, local-only PostgreSQL cluster and a second isolated recovery.
set -euo pipefail
umask 077
d=$(mktemp -d)
[[ "$d" =~ ^/[A-Za-z0-9_./-]+$ ]]
export PGUSER=postgres PGDATABASE=postgres PGHOST="$d" PGPORT=55738
unset PGSERVICE PGHOSTADDR PGPASSWORD PGOPTIONS
cleanup() {
    for data in "$d"/restored "$d"/test; do
        if [[ -s "$data/postmaster.pid" ]]; then pg_ctl -D "$data" -m fast -w stop; fi
    done
}
trap cleanup EXIT
mkdir "$d/archive"
initdb -U postgres -D "$d/test" --auth-local=trust --auth-host=reject --encoding=UTF8 --locale=C >/dev/null
cat >> "$d/test/postgresql.conf" <<CONFIG
listen_addresses = ''
unix_socket_directories = '$d'
port = 55738
shared_buffers = '16MB'
archive_mode = on
archive_command = 'test ! -f $d/archive/%f && cp %p $d/archive/%f'
CONFIG
pg_ctl -D "$d/test" -l "$d/test.log" -w start
sql(){ psql -X -At -v ON_ERROR_STOP=1 -c "$1"; }
sql 'CREATE TABLE flights(id int PRIMARY KEY, name text)'
pg_basebackup -D "$d/base" -X stream --checkpoint=fast
sql "INSERT INTO flights VALUES (1,'saved')"
point=$(sql 'SELECT clock_timestamp()')
sql 'DELETE FROM flights'
[[ "$(sql 'SELECT count(*) FROM flights')" == 0 ]]
segment=$(sql 'SELECT pg_walfile_name(pg_switch_wal())')
for i in $(seq 1 60); do
    [[ -s "$d/test/pg_wal/archive_status/$segment.done" || -f "$d/test/pg_wal/archive_status/$segment.done" ]] && break
    sleep 1
done
[[ -s "$d/archive/$segment" ]]
pg_ctl -D "$d/test" -m fast -w stop
python3 server/pitr.py --base "$d/base" --wal "$d/archive" --target "$d/restored" --at "$point"
export PGHOST="$d/restored/local"
pg_ctl -D "$d/restored" -l "$d/recovery.log" -w start || { tail -12 "$d/recovery.log"; exit 1; }
for i in $(seq 1 30); do
    [[ "$(sql 'SELECT pg_is_wal_replay_paused()')" == t ]] && break
    sleep 1
done
[[ "$(sql 'SELECT pg_is_in_recovery() AND pg_is_wal_replay_paused()')" == t ]]
[[ "$(sql 'SELECT name FROM flights WHERE id=1')" == saved ]]
echo 'PITR OK · verified physical backup, replay paused before DELETE, recovered one record'

