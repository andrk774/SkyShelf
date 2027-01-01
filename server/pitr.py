"""Prepare a fresh, local PostgreSQL recovery from a physical base and archived WAL."""
import argparse
from datetime import datetime, timezone
from pathlib import Path
import re
import shutil
import subprocess


def prepare(source, archive, target, when):
    instant = datetime.fromisoformat(when.replace('Z','+00:00'))
    if instant.tzinfo is None:
        raise ValueError('Укажите часовой пояс времени восстановления')
    instant = instant.astimezone(timezone.utc).isoformat(sep=' ')
    source, archive, target = (Path(p).resolve() for p in (source, archive, target))
    if target.exists() or any(d in target.parents for d in (source,archive)):
        raise ValueError('Выберите новую папку вне исходной копии и архива WAL')
    if not archive.is_dir() or not re.fullmatch(r'/[a-zA-Z0-9_./-]+', str(archive)):
        raise ValueError('Для WAL нужен локальный каталог без специальных символов или пробелов')
    if not any(re.fullmatch('[0-9A-F]{24}', f.name) and f.is_file() and not f.is_symlink()
               for f in archive.iterdir()):
        raise ValueError('Нет сегментов WAL')
    if not (source/'backup_manifest').is_file() or any(p.is_symlink() for p in source.rglob('*')):
        raise ValueError('Нужна полная физическая копия с манифестом без внешних ссылок')
    sock=target/'local'
    if not re.fullmatch(r'/[a-zA-Z0-9_./-]+', str(sock)) or len(str(sock))>85:
        raise ValueError('Слишком длинный или неподдерживаемый путь к локальному сокету')
    subprocess.run(['pg_verifybackup',str(source)], check=True)
    shutil.copytree(source,target)
    target.chmod(0o700)
    # Only the new copy is changed. Keep the original backup and WAL read-only.
    (target/'standby.signal').unlink(missing_ok=True)
    (target/'recovery.signal').touch(exist_ok=False)
    sock.mkdir(mode=0o700)
    conf = f"""listen_addresses = ''
unix_socket_directories = '{sock}'
archive_mode = off
primary_conninfo = ''
restore_command = 'cp -- {archive}/%f %p'
recovery_target_time = '{instant}'
recovery_target_action = 'pause'
recovery_target_inclusive = on
hot_standby = on
"""
    (target/'postgresql.auto.conf').write_text(conf, encoding='utf8')
    return sock


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    for name in ['base','wal','target','at']:
        cli.add_argument('--'+name,required=True)
    args=cli.parse_args()
    print('Каталог сокета для проверки ·',prepare(args.base,args.wal,args.target,args.at))
