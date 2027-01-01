"""Read-only HTTPS archive replica. The default operation prints a plan."""
import argparse
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import errno
from getpass import getpass, GetPassWarning
import warnings
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import ssl
import sys
import tempfile
import time
from urllib.parse import urlsplit
from uuid import UUID, uuid4

CATEGORIES = ('flights', 'routes', 'media', 'firmware')
EXTENSIONS = {'media': ('jpg','jpeg','png','heic','webp','mp4','m4v','mov','webm'),
              'firmware': ('bin','zip')}
BLOCK = 128 * 1024
MAX_JSON = 32 * 1024 * 1024
TEMPORARY = (408, 425, 429, 500, 502, 503, 504)


class Problem(Exception):
    """Non-retryable failure, safe to display."""


class Temporary(Problem):
    pass


class Expired(Problem):
    pass


class NoChangesAPI(Problem):
    pass


def canonical(value):
    return (json.dumps(value, sort_keys=True, ensure_ascii=False, allow_nan=False,
                       separators=(',', ':'))+'\n').encode('utf-8')


def digest(data):
    return hashlib.sha256(data).hexdigest()


def identifier(value, flight=False):
    if isinstance(value, str):
        if flight and re.fullmatch('[0-9a-f]{64}', value):
            return value
        if not flight:
            try:
                if str(UUID(value)) == value:
                    return value
            except ValueError:
                pass
    raise Problem('Некорректный идентификатор записи.')


def throttle(blocks, rate):
    start, count = time.monotonic(), 0
    for part in blocks:
        if rate:
            count += len(part)
            delay = count / rate - (time.monotonic() - start)
            if delay > 0:
                time.sleep(delay)
        yield part


def retry(operation):
    for attempt in range(4):
        try:
            return operation()
        except Temporary:
            if attempt == 3:
                raise
            delay = 2 ** attempt
            print('Временная ошибка. Повтор через', delay, 'с.', file=sys.stderr)
            time.sleep(delay)


class Client:
    """Direct HTTPS only. Do not follow redirects or persist tokens."""
    def __init__(self, url, ca, rate=0):
        parsed = urlsplit(url)
        if (parsed.scheme != 'https' or not parsed.hostname or parsed.username is not None
                or parsed.path not in ('', '/') or parsed.query or parsed.fragment
                or not re.fullmatch(r'[A-Za-z0-9.-]+', parsed.hostname)
                or parsed.port == 0):
            raise Problem('Нужен HTTPS-адрес сервера без логина, пароля и пути.')
        self.host, self.port = parsed.hostname, parsed.port or 443
        self.origin = f'https://{self.host}:{self.port}'
        self.context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        self.context.hostname_checks_common_name = False
        self.context.load_verify_locations(cafile=str(ca))
        self.token = None
        self.rate = rate
        self.latency = self.skew = None

    def request(self, path, handler, body=None):
        headers = {'Accept-Encoding': 'identity'}
        if body is not None:
            if path not in ('/login','/logout'):
                raise Problem('Запись в архив запрещена.')
            headers['Content-Type'] = 'application/json'
        if self.token is not None:
            headers['Authorization'] = 'Bearer ' + self.token
        connection = http.client.HTTPSConnection(self.host, self.port, timeout=30, context=self.context)
        try:
            before = time.time()
            try:
                connection.request('POST' if body is not None else 'GET', '/api'+path, headers=headers,
                                   body=canonical(body) if body is not None else None)
                response = connection.getresponse()
            except ssl.SSLError as exc:
                raise Problem('Проверьте сертификат, имя сервера и часы.') from exc
            except (OSError, http.client.HTTPException) as exc:
                raise Temporary('Соединение с архивом прервалось.') from exc
            after = time.time()
            self.latency = max(0, round((after-before)*1000))
            if response.getheader('Date'):
                try:
                    self.skew = round(parsedate_to_datetime(response.getheader('Date')).timestamp() -
                                      (before+after)/2)
                except (ValueError, OverflowError, TypeError):
                    pass
            if path.startswith('/files/changes?') and response.status in (404, 405, 410):
                raise NoChangesAPI('Сервер не предоставляет историю удалений. Локальные файлы сохранены.')
            if response.status in TEMPORARY:
                raise Temporary(f'Сервер временно недоступен, HTTP {response.status}.')
            if response.status == 401:
                raise Expired('Проверьте данные входа или войдите повторно для продолжения.')
            if response.status != 200:
                raise Problem(f'Требуется проверка, HTTP {response.status}.')

            def chunks():
                while True:
                    try:
                        block = response.read(min(BLOCK, self.rate or BLOCK))
                    except (OSError, http.client.HTTPException) as exc:
                        raise Temporary('Соединение при чтении прервалось.') from exc
                    if not block:
                        break
                    yield block

            return handler(throttle(chunks(), self.rate if body is None else 0))
        finally:
            connection.close()

    def data(self, path, body=None):
        def decode(parts):
            buffer = bytearray()
            for part in parts:
                if len(buffer)+len(part) > MAX_JSON:
                    raise Problem('Список превышает предел 32 МиБ.')
                buffer.extend(part)
            try:
                return json.loads(buffer)
            except (ValueError, RecursionError) as exc:
                raise Problem('Сервер вернул неверный JSON.') from exc
        if body is not None:
            return self.request(path, decode, body)
        return retry(lambda: self.request(path, decode))

    def login(self, name, password):
        result = self.data('/login', dict(username=name, password=password, device='SkyShelf Replica'))
        if not re.fullmatch('[a-zA-Z0-9_-]{16,256}', result['token']):
            raise Problem('Недопустимый ответ входа.')
        self.token = result['token']
        return identifier(result['user']['id'])

    def logout(self):
        if self.token is not None:
            try:
                self.data('/logout', {})
            except (Problem, OSError):
                print('Проверьте и завершите сеанс SkyShelf Replica в Hub.', file=sys.stderr)
            finally:
                self.token = None


def verified(file, sha, size=None):
    if file.is_symlink() or not file.is_file():
        return False
    if size is not None and file.stat().st_size != size:
        return False
    state = hashlib.sha256()
    with file.open('rb') as src:
        for part in iter(lambda: src.read(BLOCK), b''):
            state.update(part)
    return state.hexdigest() == sha


def private_folder(root, folder):
    # All components below the user-chosen root come from validated IDs or constants.
    current = root
    for part in folder.relative_to(root).parts:
        current = current / part
        if current.is_symlink() or (current.exists() and not current.is_dir()):
            raise Problem('Нужен отдельный обычный каталог без ссылок.')
    if folder.resolve() != folder:
        raise Problem('Проверьте перенаправления в каталоге архива.')


def claim(root, target, parts, sha, size):
    """Write privately then publish by exclusive hard link. Never replace a file."""
    private_folder(root, target.parent)
    target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    private_folder(root, target.parent)
    fd, temp = tempfile.mkstemp(dir=target.parent, prefix='.incoming-')
    try:
        state, count = hashlib.sha256(), 0
        with os.fdopen(fd, 'wb') as file:
            for part in parts:
                count += len(part)
                if count > size:
                    raise Problem('Превышен размер из каталога.')
                state.update(part)
                if file.write(part) != len(part):
                    raise OSError(errno.EIO, 'Не удалось записать блок целиком.')
            if count != size:
                raise Temporary('Получен неполный файл.')
            if state.hexdigest() != sha:
                raise Problem('SHA-256 отличается от каталога.')
            file.flush()
            os.fsync(file.fileno())
        for name in (target, target.with_name('server-'+target.name)):
            try:
                os.link(temp, name)
            except FileExistsError:
                if verified(name, sha, size):
                    return name
                continue
            if not verified(name, sha, size):
                raise Problem('Содержимое изменилось при сохранении.')
            return name
        raise Problem('Обе локальные версии изменены. Перенесите одну вручную.')
    finally:
        Path(temp).unlink(missing_ok=True)


@dataclass
class Entry:
    kind: str
    key: str
    row: dict
    prefix: str
    size: int
    sha: str = ''
    extension: str = 'json'
    payload: bytes = b''

    @classmethod
    def build(cls, kind, row):
        key = identifier(row['id'], kind == 'flights')
        if kind in EXTENSIONS:
            size, sha = row['size'], row['sha256']
            ext = row['name'].rsplit('.',1)[-1].lower()
            if (type(size) is not int or not 0 < size <= 2**63-1 or not re.fullmatch('[0-9a-f]{64}',sha)
                    or ext not in EXTENSIONS[kind]):
                raise Problem('Неверный формат, размер или SHA-256 объекта ' + key)
            return cls(kind,key,row,key,size,sha,ext)
        if kind == 'routes':
            payload = canonical(row)
            return cls(kind,key,row,key,len(payload),digest(payload),payload=payload)
        rev = row['revision']
        if (type(rev) is not int or not 1 <= rev <= 2**63-1 or
                type(row['row_bytes']) is not int or row['row_bytes'] < 0):
            raise Problem('Неверная ревизия или размер журнала.')
        return cls(kind,key,row,f'{key}-r{rev}',row['row_bytes'] + len(canonical(row))+256)

    def locate(self, root, base):
        folder = base/self.kind
        private_folder(root, folder)
        if self.sha:
            name = self.name(self.sha)
            for candidate in (folder/name,folder/('server-'+name)):
                if verified(candidate,self.sha,self.size):
                    return candidate
        else:
            # Rows are immutable and a name/note edit advances the flight revision.
            for pattern in (self.prefix+'-*.json','server-'+self.prefix+'-*.json'):
                for candidate in folder.glob(pattern):
                    sha = candidate.stem.rsplit('-',1)[-1]
                    if (re.fullmatch('[0-9a-f]{64}',sha) and verified(candidate,sha)
                            and candidate.stat().st_size <= MAX_JSON):
                        try:
                            local = json.loads(candidate.read_bytes())
                            if self.matches(local):
                                return candidate
                        except (ValueError, RecursionError):
                            continue
        return None

    def name(self, sha):
        return f'{self.prefix}-{sha}.{self.extension}'

    def matches(self, flight):
        return (isinstance(flight,dict) and isinstance(flight.get('rows'),list)
                and all(flight.get(k)==v for k,v in self.row.items() if k!='row_bytes'))

    def fetch(self, api, root, base):
        folder = base/self.kind
        if self.kind in EXTENSIONS:
            def download(parts):
                return claim(root,folder/self.name(self.sha),parts,self.sha,self.size)
            return retry(lambda: api.request('/files/'+self.key,download))
        if self.kind == 'flights':
            flight = api.data('/flights/'+self.key)
            if not self.matches(flight):
                raise Problem('Журнал изменён на сервере. Составьте новый план.')
            data = canonical(flight)
        else:
            data = self.payload
        sha = digest(data)
        return claim(root,folder/self.name(sha),[data],sha,len(data))


def catalog(api, kinds):
    seen, result = set(), []
    for group in ('flights','routes','files'):
        if group not in kinds and (group != 'files' or not set(kinds).intersection(EXTENSIONS)):
            continue
        rows = api.data('/'+group)
        if not isinstance(rows, list):
            raise Problem('Нужен список записей.')
        for row in rows:
            kind = row['kind'] if group == 'files' else group
            if group == 'files' and kind not in EXTENSIONS:
                raise Problem('Неизвестный тип файла в архиве.')
            if kind not in kinds:
                continue
            item = Entry.build(kind,row)
            if (kind,item.key) in seen:
                raise Problem('Повтор идентификатора в каталоге.')
            seen.add((kind,item.key))
            result.append(item)
    return result


def free_space(root):
    while not root.exists():
        root = root.parent
    return shutil.disk_usage(root).free


def schedule(items, order, first, available):
    rank = {key:i for i,key in reversed(list(enumerate(first)))}
    by_size = order == 'smallest'
    items.sort(key=lambda x:x.key)
    items.sort(key=lambda x:x.size if by_size else x.row.get('created_at',''), reverse=order=='newest')
    items.sort(key=lambda x:rank.get(x.key,len(first)))
    # Reserve one filesystem block per item and leave the configured safety margin.
    blocked = set()
    for item in items:
        available -= ((item.size + 4095)//4096 + 1)*4096
        if available < 0:
            blocked.add((item.kind,item.key))
    return blocked


def when(value):
    point = datetime.fromisoformat(value.replace('Z','+00:00'))
    if not point.tzinfo:
        raise ValueError('Укажите смещение UTC.')
    return point.timestamp()


def positive(value):
    n = int(value)
    if not 1 <= n <= 2**31-1:
        raise argparse.ArgumentTypeError('Нужно положительное число.')
    return n


def arguments(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url', help='https://192.168.1.20:8443')
    parser.add_argument('folder',type=Path,help='Личный каталог архива на диске')
    parser.add_argument('--ca',type=Path,required=True,help='Доверенный SkyShelf-CA.crt')
    parser.add_argument('--only',choices=CATEGORIES,nargs='+',help='Выбранные папки на получение')
    parser.add_argument('--exclude',action='append',default=[],metavar='ID')
    parser.add_argument('--first',action='append',default=[],metavar='ID')
    parser.add_argument('--order',choices=('newest','oldest','smallest'),default='newest')
    parser.add_argument('--batch',type=positive,help='Приостановить после N задач')
    parser.add_argument('--rate-kib',type=positive,help='Ограничение приёма в КиБ/с')
    parser.add_argument('--reserve-mib',type=positive,default=16,help='Оставить свободное место в МиБ')
    parser.add_argument('--at',type=when,help='Момент запуска, например 2027-01-01T22:30:00+05:00')
    parser.add_argument('--verify',action='store_true',help='Повторно сравнить архив с текущим каталогом')
    parser.add_argument('--apply',action='store_true',help='Загрузить данные после показа плана')
    removals = parser.add_mutually_exclusive_group()
    removals.add_argument('--review-removed',action='store_true',help='Показать план переноса в локальную корзину')
    removals.add_argument('--trash-removed',metavar='CODE',help='Подтвердить код плана вместе с --apply')
    parser.add_argument('--since',type=int,metavar='REV',help='Начальная ревизия для проверки удалений')
    args = parser.parse_args(argv)
    if args.review_removed or args.trash_removed is not None:
        if args.review_removed and args.apply:
            parser.error('Для просмотра плана уберите --apply.')
        if args.trash_removed is not None and (not args.apply or not re.fullmatch('[a-f0-9]{16}',args.trash_removed)):
            parser.error('Подтвердите перенос через --apply --trash-removed КОД из плана.')
        if args.only and not set(args.only).issubset(EXTENSIONS):
            parser.error('Для корзины можно выбрать только media и firmware.')
        if args.first or args.batch or args.verify or args.at:
            parser.error('Запускайте проверку удалений отдельно от очереди и сверки.')
        if args.since is not None and not 0 <= args.since < 2**63:
            parser.error('Некорректная начальная ревизия.')
    elif args.since is not None:
        parser.error('Укажите --review-removed или --trash-removed вместе с --since.')
    return args


def label(item):
    clean = ''.join(c if c.isprintable() else '?' for c in item.row['name'][:100])
    return f'{item.kind} · {clean} · {item.key}'


def removal_events(api, since):
    data = api.data('/files/changes?since='+str(since))
    revision = data.get('revision') if isinstance(data,dict) else None
    if type(revision) is not int or not 0 <= revision < 2**63:
        raise Problem('Некорректная ревизия. Локальные файлы сохранены.')
    print('Ревизия файлов ·',revision)
    if data.get('reset') is not False or not 0 <= revision-since <= 2000:
        raise Problem('История неполна. Сверьте архив вручную. Перенос в корзину отменён.')
    if not isinstance(data.get('removed'),list) or not isinstance(data.get('items'),list):
        raise Problem('Неполный ответ истории. Локальные файлы сохранены.')
    active = {identifier(row['id']) for row in data['items']}
    if len(active) != len(data['items']) or len(active)+len(data['removed']) > revision-since:
        raise Problem('Неожиданный размер списка изменений. Перенос в корзину отменён.')
    removed, events = {}, set()
    now = time.time() + (api.skew or 0)
    for row in data['removed']:
        key = identifier(row['id'])
        event = row['revision']
        if type(event) is not int or not since < event <= revision or key in removed or event in events:
            raise Problem('Противоречивые ревизии удалений. Локальные файлы сохранены.')
        age = now - when(row['removed_at'])
        if not -2 <= age < 30*86400:
            raise Problem('Отметка вне 30-дневного окна. Перенос в корзину отменён.')
        events.add(event)
        removed[key] = (event,row['removed_at'])
    if removed:
        # Never infer deletion from a listing. A restored live ID takes precedence.
        active.update(item.key for item in catalog(api, EXTENSIONS))
    return revision,{key:event for key,event in removed.items() if key not in active}


def removal_plan(api, root, base, args, removed):
    """Use previously recorded replica paths only. Disregard arbitrary local names."""
    reports = base/'reports'
    private_folder(root,reports)
    kinds = args.only or EXTENSIONS
    candidates = {}
    for report in sorted(reports.glob('*.json')):
        if report.is_symlink() or not report.is_file() or report.stat().st_size > MAX_JSON:
            continue
        try:
            receipt = json.loads(report.read_bytes())
        except (ValueError, RecursionError):
            continue
        if not isinstance(receipt,dict) or receipt.get('server') != api.origin:
            continue
        entries = receipt.get('entries')
        if not isinstance(entries,list):
            continue
        for row in entries:
            if not isinstance(row,dict):
                continue
            kind, key, path = row.get('kind'),row.get('id'),row.get('path')
            if (not isinstance(kind,str) or kind not in kinds or not isinstance(key,str)
                    or key not in removed or key in args.exclude or not isinstance(path,str)):
                continue
            match = re.fullmatch(kind+'/(?:server-)?'+key+r'-([0-9a-f]{64})\.([a-z0-9]+)',path)
            if not match or match[2] not in EXTENSIONS[kind]:
                continue
            candidates[path] = dict(id=key, name=str(row.get('name',''))[:100], path=path,
                                    sha=match[1], event=removed[key])
    result = []
    for name,entry in sorted(candidates.items()):
        path = base/name
        private_folder(root,path.parent)
        if not path.exists() and not path.is_symlink():
            continue
        if not verified(path,entry['sha']):
            print('Локальная правка или ссылка, пропуск ·',name)
            continue
        result.append(entry)
    return result


def trash_file(root, source, destination, sha):
    """An exclusive link preserves the original if verification or publication fails."""
    private_folder(root,source.parent)
    private_folder(root,destination.parent)
    if not verified(source,sha):
        raise Problem('Локальный файл изменился. Перенос остановлен.')
    destination.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    private_folder(root,destination.parent)
    os.link(source,destination,follow_symlinks=False)
    # Check both names after linking. On any uncertainty keep the original name.
    linked = destination.lstat()
    checked = verified(destination,sha)
    current = source.lstat()
    if (not checked or not os.path.samestat(linked,current) or not os.path.samestat(linked,destination.lstat())
            or current.st_mtime_ns != linked.st_mtime_ns or linked.st_size != current.st_size):
        raise Problem('Файл изменился при переносе. Проверьте оба экземпляра.')
    source.unlink()


def review_removals(api, root, base, args):
    since = args.since or 0
    try:
        revision,removed = removal_events(api,since)
    except NoChangesAPI as error:
        print(error)
        return 2
    plan = removal_plan(api,root,base,args,removed)
    print('В локальную корзину ·',len(plan))
    for entry in plan:
        name = ''.join(c if c.isprintable() else '?' for c in entry['name'])
        print(name,'·',entry['path'],'·',entry['event'][1])
    if not plan:
        return 2 if args.trash_removed else 0
    code = digest(canonical([str(base),since,revision,plan]))[:16]
    if not args.trash_removed:
        print('Сохранены все файлы. Для переноса замените --review-removed на --apply --trash-removed',code)
        return 0
    if args.trash_removed != code:
        raise Problem('План изменился или код не подходит. Повторите --review-removed.')
    trash = base/'trash'/(str(revision)+'-'+uuid4().hex)
    private_folder(root,trash)
    for entry in plan:
        if (root/'.pause').exists():
            print('Пауза. Составьте новый план для оставшихся файлов.')
            return 2
        target = trash/entry['path']
        trash_file(root,base/entry['path'],target,entry['sha'])
        print('Перемещено ·',target.as_uri())
    return 0


def run(api, owner, args):
    if args.folder.is_symlink():
        raise Problem('Нужен отдельный каталог без ссылки.')
    root = args.folder.resolve()
    if root.exists() and not root.is_dir():
        raise Problem('Нужен каталог.')
    base = root/digest((api.origin+'/'+identifier(owner)).encode())[:24]
    if args.review_removed or args.trash_removed:
        return review_removals(api,root,base,args)
    kinds = args.only or CATEGORIES
    items = [x for x in catalog(api,kinds) if x.key not in args.exclude]
    pending, ready = [], []
    for item in items:
        found = item.locate(root,base)
        if found:
            ready.append((item,found))
        else:
            pending.append(item)
    reserve = args.reserve_mib*(1024**2)
    space = free_space(root)
    blocked = schedule(pending,args.order,args.first,space-reserve)
    print('Задержка последнего ответа',api.latency,'мс. Расхождение часов, с',
          api.skew if api.skew is not None else 'неизвестно')
    print('Проверено на диске',len(ready),'· в очереди',len(pending))
    print('К загрузке файлов',sum(x.size for x in pending if x.kind in EXTENSIONS),
          'байт · журналы, оценка',sum(x.size for x in pending if x.kind=='flights'),
          'байт · маршруты уже получены с каталогом.')
    print('Для записи около',sum(x.size for x in pending),'байт. Свободно',space,'· запас',reserve)
    for i,item in enumerate(pending,1):
        suffix = ' · не хватает места' if (item.kind,item.key) in blocked else ''
        print(i,label(item),item.size,'байт'+suffix)
    if blocked:
        raise Problem('Освободите место или сократите очередь через --only и --exclude.')
    failures = []
    if args.apply:
        for i,item in enumerate(pending,1):
            if (args.batch and i>args.batch) or (root/'.pause').exists():
                print('Пауза. Повторите запуск для продолжения. Осталось',len(pending)-i+1)
                break
            if free_space(root) < item.size+reserve:
                raise Problem('Свободное место изменилось. Повторите проверку.')
            try:
                saved = item.fetch(api,root,base)
            except OSError as error:
                # Keep a local storage failure out of the per-item/network retry path.
                if error.errno in (errno.ENOSPC, getattr(errno, 'EDQUOT', errno.ENOSPC)):
                    raise Problem('Во время записи закончилось место на диске или исчерпана квота. '
                                  'Освободите место и повторите запуск.') from error
                raise
            except (Expired,Temporary):
                raise
            except Problem as error:
                failures.append(item.key)
                print('Проверить вручную',label(item),error,file=sys.stderr)
                continue
            ready.append((item,saved))
            print(f'[{i}/{len(pending)}]',saved.as_uri())
    if args.verify:
        actual = [x for x in catalog(api,kinds) if x.key not in args.exclude] if args.apply else items
        primary = {(item.kind,item.key) for item in actual}
        for item in actual:
            if not item.locate(root,base):
                failures.append(item.key)
                print('Нет совпадения',label(item))
        for kind in set(kinds):
            folder = base/kind
            private_folder(root,folder)
            if not folder.is_dir():
                continue
            for path in folder.iterdir():
                # Ignore private files outside the replica naming scheme. A missing
                # remote item is only reported, even after successive mirror runs.
                key_length = 64 if kind == 'flights' else 36
                stem = path.name.removeprefix('server-')
                key = stem[:key_length]
                if (stem[key_length:key_length+1] != '-' or key in args.exclude
                        or not re.fullmatch(r'[0-9a-f-]+',key)
                        or not re.search(r'-[0-9a-f]{64}\.[a-z0-9]+$',stem)):
                    continue
                if (kind,key) not in primary:
                    failures.append(key)
                    print('Остался локально',kind,key,path.as_uri())
        print('Расхождений',len(set(failures)))
    if args.apply and ready:
        now = datetime.now(timezone.utc)
        receipt = canonical(dict(checked_at=now.isoformat(),server=api.origin,
                                 entries=[dict(id=x.key,kind=x.kind,name=x.row['name'],
                                               source_date=x.row.get('created_at'),path=f.relative_to(base).as_posix())
                                          for x,f in ready],
                                 pending=len(items)-len(ready),differences=sorted(set(failures)),
                                 check=set_status(args.verify,failures)))
        dest = base/'reports'/(now.strftime('%Y%m%d-%H%M%S-')+uuid4().hex+'.json')
        print('Ведомость',claim(root,dest,[receipt],digest(receipt),len(receipt)).as_uri())
    return 2 if failures else 0


def set_status(verify,failures):
    if failures:
        return 'differences'
    return 'verified' if verify else 'local'


def main(argv=None):
    args = arguments(argv)
    api = Client(args.url,args.ca,(args.rate_kib or 0)*1024)
    if args.at and not 0 <= args.at-time.time() <= 12*3600:
        raise Problem('Выберите время в ближайшие 12 часов.')
    if not sys.stdin.isatty():
        raise Problem('Для безопасного ввода пароля нужен интерактивный терминал.')
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error',GetPassWarning)
            try:
                owner = api.login(input('Имя пользователя > ').strip(),getpass('Пароль > '))
            except (GetPassWarning,EOFError):
                raise Problem('Для входа нужен терминал со скрытым вводом пароля.') from None
        if args.at:
            print('Ожидание в открытом терминале. Ctrl+C для отмены.')
            time.sleep(max(0,args.at-time.time()))
        return run(api,owner,args)
    finally:
        api.logout()


if __name__ == '__main__':
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print('Остановлено. Проверенные объекты останутся в архиве.',file=sys.stderr)
        sys.exit(130)
    except (Problem,OSError) as error:
        print(error,file=sys.stderr)
        sys.exit(1)
    except (KeyError,ValueError,TypeError,IndexError,AttributeError,RecursionError):
        print('Проверьте параметры, версию и формат каталога SkyShelf.',file=sys.stderr)
        sys.exit(1)

