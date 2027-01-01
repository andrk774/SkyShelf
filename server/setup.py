"""Prepare local secrets and start the Compose deployment. Python 3.9+."""
import argparse
import hashlib
import os
from pathlib import Path
import secrets
import ssl
import tempfile
import subprocess
import time
import urllib.request

if __package__:
    from . import deploy
else:
    import deploy

ROOT = Path(__file__).resolve().parents[1]
local_ip = deploy.local_ip


def prepare(base, host, port=None):
    config = base / '.env'
    if not config.exists():
        if not host:
            raise SystemExit('При первом запуске укажите --host с адресом сервера в домашней сети.')
        opts = dict(SKY_HOST=local_ip(host), SKY_PORT=deploy.port_number(port or 8443), SKY_BOOTSTRAP=secrets.token_hex(24),
                    SKY_PG_ADMIN=secrets.token_hex(32), SKY_PASSWORD=secrets.token_hex(32), SKY_DB='skyshelf',
                    SKY_MAX_MIB=512, SKY_QUOTA_MIB=10240, SKY_BACKUP_HOURS=24, SKY_RETENTION=7,
                    SKY_BACKUP_TIME="", SKY_BACKUP_TZ="UTC", SKY_WEEKLY=4, SKY_MONTHLY=3)
        fd = os.open(config,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        with os.fdopen(fd,'w',encoding='ascii') as out:
            for key,value in opts.items():
                out.write(f'{key}={value}\n')
    values = dict(line.split('=',1) for line in config.read_text(encoding='utf-8').splitlines()
                  if '=' in line and not line.startswith('#'))
    ip = local_ip(values['SKY_HOST'])
    if port is not None and port != deploy.port_number(values.get('SKY_PORT',8443)):
        raise SystemExit('Порт уже задан. Используйте server/deploy.py address --port для плана переноса.')
    if host and host!=ip:
        raise SystemExit('Другой адрес уже указан в .env. Исправьте SKY_HOST, сохранив пароли.')
    (base/'backups').mkdir(mode=0o700,exist_ok=True)
    return ip


def preflight(ip, port=8443):
    try:
        result=subprocess.run(['docker','info','--format','{{.ServerVersion}}'],
                              text=True,capture_output=True,timeout=20)
    except FileNotFoundError:
        raise SystemExit('Установите Docker Engine или Docker Desktop.')
    except subprocess.TimeoutExpired:
        raise SystemExit('Docker не ответил за 20 секунд.')
    if result.returncode:
        forbidden=any(x in result.stderr.lower() for x in ('permission denied','access is denied','доступ запрещен'))
        raise SystemExit('Нет прав доступа к Docker.' if forbidden else 'Запустите службу Docker или Docker Desktop.')
    print('Docker', result.stdout.strip())
    subprocess.run(['docker','compose','version'],check=True,timeout=20)
    try:
        with tempfile.NamedTemporaryFile(dir=ROOT/'backups') as sample:
            sample.write(b'check')
            sample.flush()
        deploy.assert_available(ip, port)
    except OSError as err:
        raise SystemExit(f'Проверьте папку backups. {err}')
    print(f'Запись доступна. Порт {port} свободен. Конфигурация прошла проверку.')


def main():
    p=argparse.ArgumentParser()
    p.add_argument('--host',type=local_ip)
    p.add_argument('--port',type=deploy.port_number)
    p.add_argument('--plan',action='store_true',help='Показать изменения без записи и запуска')
    p.add_argument('--mirror',action='store_true',help='Дополнительная копия на подключённый накопитель')
    p.add_argument('--mini',action='store_true',help='Профиль с ограничением памяти')
    p.add_argument('--init-only',action='store_true')
    p.add_argument('--offline',action='store_true',help='Use previously built or imported images.')
    p.add_argument('--wizard',action='store_true',help='Интерактивная проверка первой установки')
    p.add_argument('--check-only',action='store_true',help='Проверить готовность перед первым запуском')
    args=p.parse_args()
    if args.plan:
        deploy.change_plan(ROOT,args.host,args.port)
        print('Образы локальные.' if args.offline else 'Для app предусмотрена сборка.')
        if args.mirror: print('Для дублирования копий нужен отдельный каталог SKY_MIRROR_DIR.')
        if args.mini: print('Ограничения памяти и загрузок применятся к профилю мини-ПК.')
        return
    args.preflight=args.wizard or args.check_only
    if args.wizard and not args.host and not (ROOT/'.env').exists():
        hosts=deploy.interfaces()
        print('IPv4 компьютера', ', '.join(hosts))
        args.host=local_ip(input('Локальный адрес для HTTPS (127.0.0.1 для этого ПК) > ').strip())
    if args.preflight:
        print('План установки',ROOT,'· настройки', 'сохранить' if (ROOT/'.env').exists() else 'создать .env',
              '· копии в backups · PostgreSQL, приложение, Caddy и проверка копий')

    ip=prepare(ROOT,args.host,args.port)
    port=deploy.port_number(deploy.settings(ROOT).get('SKY_PORT',8443))
    if args.preflight:
        preflight(ip,port)
        print('Платформа',deploy.engine())
        if args.check_only: return
    if args.init_only:
        print('Файл .env и каталог backups готовы.')
        return
    # The PostgreSQL entrypoint reads this public script as the postgres user.
    init_script = ROOT/'server/init-db.sh'
    if os.name=='posix' and init_script.stat().st_mode & 0o555 != 0o555:
        init_script.chmod(0o755)
    url='https://'+ip+':'+str(port)
    env={k:v for k,v in os.environ.items() if not k.startswith('SKY_')}
    def compose(*commands,check=True):
        files=['-f','compose.yaml']
        if args.mini:
            files.extend(['-f','server/compose.mini.yaml'])
        if args.mirror:
            files.extend(['-f','server/compose.mirror.yaml'])
        return subprocess.run(['docker','compose',*files,*commands],cwd=ROOT,env=env,check=check)
    compose('config','-q')
    if not args.preflight:
        print('Платформа',deploy.engine())
    if args.offline:
        deploy.inspect(deploy.images(),deploy.engine())
    flags=['--no-build','--pull','never'] if args.offline else ['--build']
    compose('up','-d','--wait','--wait-timeout','240',*flags)
    if args.wizard:
        deploy.writable()
    cert=ROOT/'SkyShelf-CA.crt'
    for _ in range(20):
        r=compose('cp','proxy:/data/caddy/pki/authorities/local/root.crt',str(cert),check=False)
        if r.returncode==0:
            try:
                tls=ssl.create_default_context(cafile=str(cert))
                client=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPSHandler(context=tls))
                with client.open(url+'/health',timeout=3) as response:
                    if response.status==200:
                        break
            except OSError:
                pass
        time.sleep(2)
    else:
        raise SystemExit('Не удалось проверить HTTPS. Выполните docker compose logs --tail=50.')
    fingerprint=hashlib.sha256(ssl.PEM_cert_to_DER_cert(cert.read_text())).hexdigest()
    print('Сервер готов.',url)
    print('Открытый сертификат',cert.name,'SHA-256',fingerprint)
    print('Для первой регистрации возьмите код SKY_BOOTSTRAP из .env. Не пересылайте этот файл.')


if __name__=='__main__':
    main()
