"""Operator tools for SkyShelf. Use python server/deploy.py --help.

Only an explicit operation contacts an engine, probes the chosen address, or
changes configuration. Backup contents and Compose secrets are never printed.
"""
import argparse
import hashlib
import http.client
import ipaddress
import json
import os
from pathlib import Path
import platform
import shutil
import socket
import ssl
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
PRIVATE = tuple(map(ipaddress.ip_network, ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '127.0.0.0/8')))
COMPOSE = ['docker', 'compose']
# Both base images use official multi-platform Linux builds. The local app is
# built for the engine running the export, not necessarily the host's CPU.
ARCH = {'x86_64': 'amd64', 'amd64': 'amd64', 'aarch64': 'arm64', 'arm64': 'arm64'}


def local_ip(value):
    ip = ipaddress.IPv4Address(value)
    if not any(ip in network for network in PRIVATE):
        raise ValueError('Используйте IPv4-адрес локальной сети.')
    return str(ip)


def port_number(value):
    port = int(value)
    if not 1024 <= port <= 65535:
        raise ValueError('Нужен порт 1024…65535')
    return port


def interfaces():
    candidates = {'127.0.0.1'}
    try:
        candidates.update(x[4][0] for x in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET))
    except OSError:
        pass
    try:
        if platform.system() == 'Linux':
            result = subprocess.run(['ip', '-j', '-4', 'addr', 'show', 'up'], capture_output=True,
                                    timeout=4, text=True, check=True)
            candidates.update(i['local'] for x in json.loads(result.stdout) for i in x['addr_info'])
        elif os.name == 'nt':
            result = subprocess.run(['powershell.exe', '-NoProfile', '-Command',
                                     'Get-NetIPAddress -AddressFamily IPv4 | Select-Object -ExpandProperty IPAddress'],
                                    capture_output=True, timeout=6, text=True, check=True)
            candidates.update(result.stdout.split())
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        pass
    found = []
    for ip in candidates:
        try:
            found.append(local_ip(ip))
        except ValueError:
            continue
    return sorted(set(found), key=ipaddress.ip_address)


def settings(base=ROOT):
    path = base / '.env'
    if not path.exists():
        return {}
    return dict(line.split('=', 1) for line in path.read_text(encoding='utf-8').splitlines()
                if '=' in line and not line.startswith('#'))


def docker(*args, timeout=60):
    env = {k: v for k, v in os.environ.items() if not k.startswith('SKY_')}
    # Never log config output. With --images only image references are exposed.
    proc = subprocess.run(['docker', *args], cwd=ROOT, env=env, text=True,
                          capture_output=True, timeout=timeout)
    if proc.returncode:
        raise SystemExit('Сбой Docker в операции ' + ' '.join(args[:2]) + '. Проверьте службу, образы и права.')
    return proc.stdout.strip()


def architecture(value):
    os_name, _, cpu = value.lower().strip().partition('/')
    if os_name != 'linux' or cpu not in ARCH:
        raise SystemExit('Проверены Linux-образы amd64 и arm64. Нужен совместимый Docker Engine.')
    return 'linux/' + ARCH[cpu]


def engine():
    return architecture(docker('info', '--format', '{{.OSType}}/{{.Architecture}}'))


def images():
    names = sorted(set(docker('compose', 'config', '--images').splitlines()))
    if not names or any(not n or n.startswith('-') for n in names):
        raise SystemExit('Не удалось получить список образов.')
    return names


def inspect(names, target):
    for image in names:
        actual = docker('image', 'inspect', '--format', '{{.Os}}/{{.Architecture}}', image)
        if architecture(actual) != target:
            raise SystemExit('Платформа образа отличается от платформы сервера: ' + image)


def digest(path):
    check = hashlib.sha256()
    with path.open('rb') as src:
        for block in iter(lambda: src.read(1024 * 1024), b''):
            check.update(block)
    return check.hexdigest()


def export_images(folder):
    platform_id, names = engine(), images()
    inspect(names, platform_id)
    folder.mkdir(mode=0o700, exist_ok=False)
    archive = folder / 'images.tar'
    try:
        docker('image', 'save', '-o', str(archive.resolve()), *names, timeout=3600)
        info = dict(platform=platform_id, images=names, sha256=digest(archive), size=archive.stat().st_size)
        (folder / 'images.json').write_text(json.dumps(info, indent=2) + '\n', encoding='utf-8')
    except BaseException:
        # This directory was just allocated exclusively for this export.
        for file in (archive, folder / 'images.json'):
            file.unlink(missing_ok=True)
        folder.rmdir()
        raise
    print('Экспортировано образов', len(names), platform_id, info['size'], 'байт. Отдельно перенесите исходники.')


def import_images(folder):
    archive = folder / 'images.tar'
    info = json.loads((folder / 'images.json').read_text(encoding='utf-8'))
    if info.get('size') != archive.stat().st_size or info.get('sha256') != digest(archive):
        raise SystemExit('Архив отличается от ведомости.')
    platform_id, names = engine(), images()
    if info.get('platform') != platform_id or info.get('images') != names:
        raise SystemExit('Проверьте архитектуру и редакцию проекта в каталоге назначения.')
    docker('image', 'load', '-i', str(archive.resolve()), timeout=3600)
    inspect(names, platform_id)
    print('Образы доступны локально. Запустите python server/setup.py --offline.')


def check_port(ip, port):
    local_ip(ip)
    with socket.socket() as sock:
        if os.name == 'nt':
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        sock.bind((ip, port_number(port)))


def assert_available(ip, port):
    try:
        check_port(ip, port)
    except OSError:
        for candidate in (8444, 9443, 18443):
            try:
                check_port(ip, candidate)
            except OSError:
                continue
            raise SystemExit(f'Порт {port} занят. Доступен порт {candidate}. Укажите --port {candidate}.')
        raise SystemExit(f'Проверьте адрес интерфейса {ip} и порт {port}.')


def change_plan(base, host=None, port=None):
    old = settings(base)
    source = old.get('SKY_HOST')
    ip = local_ip(host or source or '127.0.0.1')
    previous = port_number(old.get('SKY_PORT', 8443))
    target = port_number(port if port is not None else previous)
    changed = ip != source or previous != target
    if not source:
        print('Первая установка. Службы db, app, proxy и backup. Адрес нужно указать явно.')
    elif changed:
        print(f'Смена адреса proxy. https://{source}:{previous} → https://{ip}:{target}')
        print('На телефонах дождитесь синхронизации. Смените адрес в профиле. Сверьте отпечаток CA.')
    else:
        print('Адрес сохранён. Перезапуск для изменения адреса не требуется.')
    return ip, target, changed


def relocate(base, host, port):
    dest = base / '.env'
    if not dest.is_file() or dest.is_symlink():
        raise SystemExit('Нужен существующий обычный файл .env.')
    ip, target, changed = change_plan(base, host, port)
    if not changed:
        return
    assert_available(ip, target)
    original = dest.read_bytes()
    entries = original.decode('utf-8').splitlines()
    if any(sum(line.startswith(key + '=') for line in entries) > 1 for key in ('SKY_HOST', 'SKY_PORT')):
        raise SystemExit('Повтор ключа в .env.')
    entries = [line for line in entries if not line.startswith(('SKY_HOST=', 'SKY_PORT='))]
    entries.extend((f'SKY_HOST={ip}', f'SKY_PORT={target}'))
    fd, name = tempfile.mkstemp(dir=base, prefix='.env.move-')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as dst:
            dst.write('\n'.join(entries) + '\n')
            dst.flush()
            os.fsync(dst.fileno())
        if dest.read_bytes() != original:
            raise SystemExit('Настройки изменились одновременно. Повторите план.')
        os.replace(name, dest)
    finally:
        Path(name).unlink(missing_ok=True)
    print('Адрес записан. Для применения и проверки запустите python server/setup.py --offline.')


def probe(host, port, ca):
    ip, port = local_ip(host), port_number(port)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    context.load_verify_locations(cafile=str(ca))
    client = http.client.HTTPSConnection(ip, port, context=context, timeout=7)
    start = time.monotonic()
    try:
        try:
            client.connect()
        except ssl.SSLError as exc:
            raise SystemExit('TCP доступен. Проверьте сертификат, имя, часы и доверие к CA.') from exc
        except OSError as exc:
            raise SystemExit('Нет соединения TCP. Проверьте адрес, Wi-Fi, порт и межсетевой экран.') from exc
        leaf = client.sock.getpeercert()
        for cert, label, margin in [(leaf, 'Сертификат HTTPS', 3600),
                                   *[(x, 'Корневой CA', 30 * 86400) for x in context.get_ca_certs()]]:
            remaining = ssl.cert_time_to_seconds(cert['notAfter']) - time.time()
            print(label, 'действителен до', cert['notAfter'], '· скоро истекает' if remaining < margin else '')
        client.request('GET', '/health')
        response = client.getresponse()
        if response.status != 200:
            raise SystemExit(f'HTTPS работает, приложение не готово. HTTP {response.status}.')
        status = json.loads(response.read(4096))
        if not isinstance(status, dict) or status.get('ok') is not True:
            raise SystemExit('Неожиданный ответ проверки готовности.')
        print('Готово', status.get('version', '—'), round((time.monotonic()-start)*1000), 'мс')
    finally:
        client.close()


def status():
    """Actual Compose container state, distinct from app business metrics."""
    raw = docker('compose', 'ps', '--all', '--format', 'json')
    # Compose emits either a JSON array or one complete JSON object per line.
    rows = json.loads(raw) if raw.startswith('[') else [json.loads(line) for line in raw.splitlines() if line]
    for name in ('db', 'app', 'proxy', 'backup'):
        selected = [r for r in rows if r.get('Service') == name]
        print(name, '·', ', '.join('/'.join(filter(None, (r.get('State'), r.get('Health'))))
                                   for r in selected) or 'нет контейнера')


def db_report():
    """Summarise just timing, state and wait classes. No SQL or client data."""
    sql = """SELECT count(*) AS connections,current_setting('max_connections') AS cluster_limit,
              count(*)*100>=current_setting('max_connections')::int*80 AS over_80_percent
             FROM pg_stat_activity WHERE backend_type='client backend';
             SELECT coalesce(wait_event_type,'executing') AS wait_class,count(*) AS slow_requests,
                    min(date_trunc('second',now()-query_start)) AS shortest,
                    max(date_trunc('second',now()-query_start)) AS longest
             FROM pg_stat_activity WHERE datname=current_database() AND state='active'
               AND backend_type='client backend' AND pid<>pg_backend_pid()
               AND now()-query_start>=interval '2 seconds'
             GROUP BY 1 ORDER BY 2 DESC"""
    print(docker('compose', 'exec', '-T', 'backup', 'psql', '-X', '-P', 'pager=off', '-v',
                 'ON_ERROR_STOP=1', '-c', sql))



def writable():
    # Same image, uid, volume and mount flags used by the scheduled backup job.
    docker('compose', 'run', '--pull', 'never', '--rm', '--no-deps', '--entrypoint', '/bin/sh', 'backup',
           '-ec', 'f=$(mktemp /backups/.check.XXXXXXXX); trap \'rm -f "$f"\' EXIT; '
                  'printf ok > "$f"; test "$(cat "$f")" = ok')
    print('Контейнер backup может создавать и читать файлы в /backups.')


def ups_event(expected, apply):
    # Inputs are sent by upsmon. Never execute a command from an event message.
    if not expected or expected!=os.environ.get('UPSNAME'):
        return 'Событие другого ИБП пропущено.'
    if os.environ.get('NOTIFYTYPE') not in ('LOWBATT','FSD'):
        return 'Событие не требует остановки.'
    if not apply:
        return 'Проверка ИБП · будет выполнена остановка proxy, app, backup, db.'
    shutdown()
    return 'Остановка по сигналу ИБП завершена.'


def wait_for_writers(seconds=30):
    # Scope this to the non-superuser owning SkyShelf data, even after a restore
    # into a new database. This probe does not need to read SQL or client names.
    sql = """SELECT count(*) FROM pg_stat_activity
             WHERE usename=current_user AND backend_type='client backend'
               AND pid<>pg_backend_pid() AND backend_xid IS NOT NULL"""
    deadline = time.monotonic() + seconds
    while True:
        count = docker('compose', 'exec', '-T', 'db', 'psql', '-X', '-At', '-v', 'ON_ERROR_STOP=1',
                       '-U', 'skyshelf', '-d', 'postgres', '-c', sql, timeout=6)
        if count == '0':
            return
        if not count.isdecimal() or time.monotonic() >= deadline:
            raise SystemExit('Не удалось подтвердить завершение записей. Команда остановки базы не отправлена.')
        time.sleep(0.5)


def shutdown():
    # Preserve volumes and the Compose project. Stop accepting requests first.
    for name, seconds in [('proxy', 30), ('app', 100), ('backup', 120), ('db', 120)]:
        if name in ('app', 'db'):
            running = docker('compose', 'ps', '--status', 'running', '--services', 'db', timeout=6)
            if 'db' in running.splitlines():
                wait_for_writers()
        docker('compose', 'stop', '--timeout', str(seconds), name, timeout=seconds+30)
        print('Остановлен', name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    for op in ('interfaces', 'platform', 'writable', 'shutdown', 'status', 'db-report'):
        sub.add_parser(op)
    for op in ('export-images', 'import-images'):
        sub.add_parser(op).add_argument('path', type=Path)
    ups = sub.add_parser('ups-event')
    ups.add_argument('--name',required=True)
    ups.add_argument('--apply',action='store_true')
    ups.add_argument('message',nargs='?')
    move = sub.add_parser('address')
    move.add_argument('--host', type=local_ip)
    move.add_argument('--port', type=port_number)
    move.add_argument('--apply', action='store_true')
    ping = sub.add_parser('probe')
    ping.add_argument('--host', type=local_ip, required=True)
    ping.add_argument('--port', type=port_number, default=8443)
    ping.add_argument('--ca', type=Path, default=ROOT/'SkyShelf-CA.crt')
    args = parser.parse_args()
    if args.command == 'interfaces':
        print('\n'.join(interfaces()))
    if args.command == 'platform':
        print(engine())
    if args.command == 'probe':
        probe(args.host, args.port, args.ca)
    if args.command == 'address':
        (relocate if args.apply else change_plan)(ROOT, args.host, args.port)
    if args.command == 'status':
        status()
    if args.command == 'db-report':
        db_report()
    if args.command == 'writable':
        writable()
    if args.command == 'ups-event':
        print(ups_event(args.name,args.apply))
        return
    if args.command == 'shutdown':
        shutdown()
    if args.command == 'export-images':
        export_images(args.path)
    if args.command == 'import-images':
        import_images(args.path)


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        raise SystemExit(str(error)) from None

