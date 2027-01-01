"""Offline snapshot selection and additive recovery from a separate database."""
import argparse
import datetime as dt
import os
from pathlib import Path
import re
from uuid import UUID

if __package__:
    from . import deploy
else:
    import deploy


def before(folder, when):
    """Never select unverified, symlinked, future or malformed snapshots."""
    limit = dt.datetime.fromisoformat(when.replace('Z', '+00:00'))
    if not limit.tzinfo:
        raise ValueError('Добавьте UTC-смещение к моменту отбора.')
    for file in sorted(folder.glob('skyshelf-*.dump'), reverse=True):
        match = re.fullmatch(r'skyshelf-(\d{8}-\d{6})-[A-Za-z0-9]{8}\.dump', file.name)
        if not match:
            continue
        try:
            started = dt.datetime.strptime(match.group(1), '%Y%m%d-%H%M%S').replace(tzinfo=dt.timezone.utc)
        except ValueError:
            continue
        if started > limit:
            continue
        ledger = Path(str(file)+'.counts')
        checksum = Path(str(file)+'.sha256')
        if any(p.is_symlink() or not p.is_file() for p in (file, ledger, checksum)):
            continue
        if checksum.stat().st_size > 128 or deploy.digest(file) != checksum.read_text('ascii').strip():
            raise ValueError('Контрольная сумма не совпадает для ' + file.name)
        return file
    raise ValueError('До этого момента нет полных копий с ведомостью и SHA-256.')


def transfer(source, dest, kind, owner, key, apply):
    """Read just one project and never overwrite an existing record."""
    if kind == 'route':
        table = 'routes'
        key = UUID(key)
        fields = 'owner,id,created_at,name,points'
        values = '%s,%s,%s,%s,%s::jsonb'
        select = 'owner,id,created_at,name,points::text'
    elif kind == 'flight' and re.fullmatch('[0-9a-f]{64}', key):
        table = 'flights'
        fields = 'owner,id,created_at,name,stats,samples,note,revision'
        values = '%s,%s,%s,%s,%s::jsonb,%s::jsonb,%s,%s'
        select = 'owner,id,created_at,name,stats::text,samples::text,note,revision'
    else:
        raise ValueError('Проверьте тип и идентификатор проекта.')
    source.execute('SET TRANSACTION READ ONLY')
    row = source.execute(f'SELECT {select} FROM {table} WHERE owner=%s AND id=%s', (owner,key)).fetchone()
    if not row:
        raise ValueError('У владельца нет такой записи в копии.')
    if not dest.execute('SELECT 1 FROM accounts WHERE id=%s AND active AND delete_at IS NULL FOR UPDATE',
                        (owner,)).fetchone():
        raise ValueError('В рабочей базе нужен действующий владелец с тем же UUID.')
    if dest.execute(f'SELECT 1 FROM {table} WHERE owner=%s AND id=%s', (owner,key)).fetchone():
        raise ValueError('Запись уже существует. Перезапись запрещена.')
    if apply:
        dest.execute(f'INSERT INTO {table}({fields}) VALUES ({values})', row)
        dest.execute(f'UPDATE accounts SET {table}={table}+1 WHERE id=%s', (owner,))


def collection(source, dest, owner, project, apply):
    if not project.strip() or len(project)>100:
        raise ValueError('Проверьте название проекта.')
    source.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')
    ids=source.execute('SELECT id FROM flights WHERE owner=%s AND project=%s ORDER BY id',
                       (owner,project)).fetchall()
    if not ids:
        raise ValueError('У владельца нет такого проекта в копии.')
    if not dest.execute('SELECT 1 FROM accounts WHERE id=%s AND active AND delete_at IS NULL FOR UPDATE',
                        (owner,)).fetchone():
        raise ValueError('Проверьте владельца проекта.')
    if dest.execute('SELECT 1 FROM flights WHERE owner=%s AND (id=ANY(%s) OR project=%s) LIMIT 1',
                    (owner,[row[0] for row in ids],project)).fetchone():
        raise ValueError('Есть совпадения с существующим проектом или записями. Ничего не добавлено.')
    if apply:
        with source.cursor(name='project_restore') as stream:
            stream.itersize=2
            stream.execute('''SELECT owner,id,created_at,name,stats::text,samples::text,note,revision,project
                FROM flights WHERE owner=%s AND project=%s ORDER BY id''',(owner,project))
            for row in stream:
                dest.execute('''INSERT INTO flights(owner,id,created_at,name,stats,samples,note,revision,project)
                    VALUES (%s,%s,%s,%s,%s::jsonb,%s::jsonb,%s,%s,%s)''',row)
        dest.execute('UPDATE accounts SET flights=flights+1 WHERE id=%s',(owner,))
    return len(ids)


def recover(args):
    if not re.fullmatch('sky_recovered_[0-9]{8}_[0-9]{6}', args.source):
        raise ValueError('Укажите имя новой базы из вывода restore.sh.')
    import psycopg
    uri = os.getenv('DATABASE_URL', '')
    try:
        with psycopg.connect(uri, dbname=args.source, connect_timeout=5) as src, \
                psycopg.connect(uri, connect_timeout=5) as dst:
            if src.info.dbname == dst.info.dbname:
                raise ValueError('Сначала восстановите отдельную базу.')
            if args.kind=='collection':
                count=collection(src,dst,args.owner,args.id,args.apply)
            else:
                transfer(src,dst,args.kind,args.owner,args.id,args.apply)
                count=1
    except psycopg.Error as err:
        raise SystemExit('Проверьте доступность обеих баз, версии схем и отсутствие конфликта записей.') from err
    if args.apply:
        print('Добавлено записей ·',count)
    else:
        print('Доступно записей ·',count,'· для добавления повторите с --apply.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    pick = sub.add_parser('before')
    pick.add_argument('--at', required=True)
    pick.add_argument('--folder', type=Path, default=deploy.ROOT/'backups')
    item = sub.add_parser('project')
    item.add_argument('--source', required=True)
    item.add_argument('--owner', type=UUID, required=True)
    item.add_argument('--kind', choices=('flight','route','collection'), required=True)
    item.add_argument('--id', required=True)
    item.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    if args.command == 'before':
        print(before(args.folder,args.at).name)
    else:
        recover(args)


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError) as exc:
        raise SystemExit(str(exc)) from None

