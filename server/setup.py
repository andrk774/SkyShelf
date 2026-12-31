"""Prepare local secrets and start the Compose deployment. Python 3.9+."""
import argparse
import hashlib
import ipaddress
import os
from pathlib import Path
import secrets
import ssl
import subprocess
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
PRIVATE = tuple(map(ipaddress.ip_network, ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16','127.0.0.0/8')))


def local_ip(value):
    ip = ipaddress.IPv4Address(value)
    if not any(ip in network for network in PRIVATE):
        raise ValueError('Используйте IPv4-адрес локальной сети.')
    return str(ip)


def prepare(base, host):
    config = base / '.env'
    if not config.exists():
        if not host:
            raise SystemExit('При первом запуске укажите --host с адресом сервера в домашней сети.')
        opts = dict(SKY_HOST=local_ip(host), SKY_BOOTSTRAP=secrets.token_hex(24),
                    SKY_PG_ADMIN=secrets.token_hex(32), SKY_PASSWORD=secrets.token_hex(32), SKY_DB='skyshelf',
                    SKY_MAX_MIB=512, SKY_QUOTA_MIB=10240, SKY_BACKUP_HOURS=24, SKY_RETENTION=7)
        fd = os.open(config,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        with os.fdopen(fd,'w',encoding='ascii') as out:
            for key,value in opts.items():
                out.write(f'{key}={value}\n')
    values = dict(line.split('=',1) for line in config.read_text(encoding='ascii').splitlines()
                  if '=' in line and not line.startswith('#'))
    ip = local_ip(values['SKY_HOST'])
    if host and host!=ip:
        raise SystemExit('Другой адрес уже указан в .env. Исправьте SKY_HOST, сохранив пароли.')
    (base/'backups').mkdir(mode=0o700,exist_ok=True)
    return ip


def main():
    p=argparse.ArgumentParser()
    p.add_argument('--host',type=local_ip)
    p.add_argument('--init-only',action='store_true')
    p.add_argument('--offline',action='store_true',help='Use previously built or imported images.')
    args=p.parse_args()
    ip=prepare(ROOT,args.host)
    if args.init_only:
        print('Файл .env и каталог backups готовы.')
        return
    # The PostgreSQL entrypoint reads this public script as the postgres user.
    init_script = ROOT/'server/init-db.sh'
    if os.name=='posix' and init_script.stat().st_mode & 0o555 != 0o555:
        init_script.chmod(0o755)
    url='https://'+ip+':8443'
    env={k:v for k,v in os.environ.items() if not k.startswith('SKY_')}
    def compose(*commands,check=True):
        return subprocess.run(['docker','compose',*commands],cwd=ROOT,env=env,check=check)
    compose('config','-q')
    flags=['--no-build','--pull','never'] if args.offline else ['--build']
    compose('up','-d','--wait','--wait-timeout','240',*flags)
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
