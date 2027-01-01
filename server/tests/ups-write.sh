#!/usr/bin/env bash
# Isolated Unix socket. The only real service stopped is the cluster we create.
set -euo pipefail
umask 077
unset PGSERVICE PGHOSTADDR PGPASSWORD PGOPTIONS PGSERVICEFILE
export PGPORT=55739 PGUSER=postgres PGDATABASE=postgres
python3 -B - <<'PY'
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from unittest.mock import patch
import psycopg
from server import deploy

with TemporaryDirectory() as tmp:
    base = Path(tmp).resolve()
    db = base / 'db'
    os.environ.update(PGHOST=str(base), UPSNAME='bench@localhost', NOTIFYTYPE='LOWBATT')
    subprocess.run(['initdb', '-D', str(db), '-U', 'postgres', '--auth-local=trust', '--auth-host=reject',
                    '--encoding=UTF8', '--locale=C'], check=True, stdout=subprocess.DEVNULL)
    with (db / 'postgresql.conf').open('a') as f:
        f.write("\nlisten_addresses=''\nport=55739\nshared_buffers='16MB'\n")
        f.write("unix_socket_directories='" + str(base).replace("'", "''") + "'\n")

    def control(op):
        subprocess.run(['pg_ctl', '-D', str(db), '-l', str(base/'test.log'), '-m', 'fast', '-w', op], check=True)

    stops, probes = [], []
    try:
        control('start')
        with psycopg.connect(autocommit=True) as root:
            root.execute("CREATE ROLE skyshelf LOGIN")
            root.execute("CREATE TABLE ups_probe(id int PRIMARY KEY)")
            root.execute("GRANT INSERT ON ups_probe TO skyshelf")
        with psycopg.connect(user='skyshelf') as writer:
            writer.execute('INSERT INTO ups_probe VALUES (17)')

            def service(*args, timeout):
                assert args[0] == 'compose'
                if args[1] == 'ps':
                    return 'db'
                if args[1] == 'exec':
                    assert args[2:5] == ('-T', 'db', 'psql')
                    count = subprocess.check_output(args[4:], text=True, timeout=timeout).strip()
                    probes.append(count)
                    if len(probes) == 1:
                        assert count == '1'
                        writer.commit()
                    return count
                assert args[1] == 'stop'
                stops.append(args[-1])
                if args[-1] == 'app':
                    assert probes == ['1', '0']
                    writer.close()
                if args[-1] == 'db':
                    assert probes == ['1', '0', '0']
                    control('stop')
                return ''

            with patch.object(deploy, 'docker', side_effect=service):
                deploy.ups_event('bench@localhost', True)
            assert stops == ['proxy', 'app', 'backup', 'db']
        control('start')
        with psycopg.connect() as check:
            assert check.execute('SELECT id FROM ups_probe').fetchall() == [(17,)]
        print('UPS OK · committed row survived a PostgreSQL restart')
    finally:
        if (db/'postmaster.pid').exists():
            control('stop')
PY
