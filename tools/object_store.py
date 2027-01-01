"""Копия медиафайлов из ведомости SkyShelf Replica. По умолчанию только план."""
import argparse
from contextlib import closing, contextmanager
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile
from urllib.parse import urlsplit

if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.replica import (BLOCK, MAX_JSON, EXTENSIONS, Problem, canonical, digest,
                            identifier, private_folder, verified)


def require(ok, reason):
    if not ok:
        raise Problem(reason)


def sha(value):
    require(isinstance(value, str) and re.fullmatch('[0-9a-f]{64}', value), 'Неверный SHA-256.')
    return value


def regular(path):
    require(not path.is_symlink() and path.is_file(), 'Нужен обычный файл без ссылки.')


def directory(path):
    result = Path(os.path.abspath(path))
    require(result.resolve() == result and not result.is_symlink(), 'Путь содержит ссылку.')
    return result


def receipt(path):
    regular(path)
    root = directory(path.parent)
    base = root.parent
    require(root.name == 'reports' and re.fullmatch('[a-f0-9]{24}', base.name),
            'Используйте ведомость из каталога профиля Replica.')
    require(path.stat().st_size <= MAX_JSON, 'Слишком большая ведомость.')
    payload = path.read_bytes()
    data = json.loads(payload)
    require(isinstance(data, dict) and isinstance(data.get('entries'), list)
            and data.get('check') in ('verified', 'local') and not data.get('differences'),
            'Нужна ведомость без расхождений.')
    items = {}
    for row in data['entries']:
        require(isinstance(row, dict), 'Некорректная запись.')
        if row.get('kind') != 'media':
            continue
        uid = identifier(row['id'])
        require(uid not in items, 'Повтор идентификатора в ведомости.')
        name = row['path']
        match = re.fullmatch('media/(?:server-)?' + uid + r'-([0-9a-f]{64})\.([a-z0-9]+)', name)
        require(match and match[2] in EXTENSIONS['media'], 'Путь не соответствует ID медиа.')
        require(isinstance(row['name'], str) and isinstance(row.get('source_date'), (str, type(None))),
                'Некорректная подпись медиа.')
        checksum = match[1]
        items[uid] = dict(id=uid, path=name, name=row['name'], source_date=row.get('source_date'),
                          sha256=checksum, key=f'{base.name}/sha256/{checksum[:2]}/{checksum}')
    return base, digest(payload), items


def validate(stream, checksum, size):
    h, length = hashlib.sha256(), 0
    while True:
        part = stream.read(BLOCK)
        if not part:
            break
        length += len(part)
        require(length <= size, 'Размер объекта больше указанного.')
        h.update(part)
    require(length == size and h.hexdigest() == checksum, 'Нарушена целостность объекта.')


class Disk:
    def __init__(self, path, base):
        self.root = directory(path)
        require(not self.root.exists() or self.root.is_dir(), 'Нужен каталог объектов.')
        archive = base.parent
        require(self.root != archive and archive not in self.root.parents and self.root not in archive.parents,
                'Разместите хранилище отдельно от реплики.')

    @contextmanager
    def open(self, key):
        path = self.root/key
        private_folder(self.root, path.parent)
        regular(path)
        with path.open('rb') as src:
            yield src

    def put(self, key, src, checksum, size):
        path = self.root/key
        private_folder(self.root, path.parent)
        if path.is_symlink() or path.exists():
            require(verified(path, checksum, size), 'Найден конфликт. Существующий объект не заменён.')
            return
        path.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
        private_folder(self.root, path.parent)
        fd, tmp = tempfile.mkstemp(dir=path.parent, prefix='.incoming-')
        try:
            with os.fdopen(fd, 'wb') as out:
                shutil.copyfileobj(src, out, BLOCK)
                out.flush()
                os.fsync(out.fileno())
            require(verified(Path(tmp), checksum, size), 'Файл изменился при копировании.')
            try:
                # Exclusive publication of a temporary copy, never link the source.
                os.link(tmp, path)
            except FileExistsError:
                require(verified(path, checksum, size), 'Конфликт при публикации.')
        finally:
            Path(tmp).unlink(missing_ok=True)


class S3:
    """Use only the SDK's standard credential chain. Never replace an existing key."""
    def __init__(self, uri, endpoint=None, client=None):
        spec = urlsplit(uri)
        require(spec.scheme == 's3' and re.fullmatch(r'[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]', spec.netloc)
                and not spec.query and not spec.fragment, 'Проверьте адрес S3.')
        self.bucket = spec.netloc
        self.prefix = spec.path.strip('/')
        require(not self.prefix or all(re.fullmatch(r'[A-Za-z0-9_-]+', part)
                for part in self.prefix.split('/')), 'Проверьте префикс S3.')
        if endpoint:
            url = urlsplit(endpoint)
            require(url.scheme == 'https' and url.hostname and url.username is None and
                    not url.query and not url.fragment, 'Нужен HTTPS-адрес без данных входа.')
        if client is None:
            try:
                import boto3
            except ImportError:
                raise Problem('Только для S3 требуется установленный клиент boto3.') from None
            client = boto3.client('s3', endpoint_url=endpoint)
        self.client = client

    def location(self, key):
        return dict(Bucket=self.bucket, Key=self.prefix+'/'+key if self.prefix else key)

    def open(self, key):
        try:
            body = self.client.get_object(**self.location(key))['Body']
        except Exception:
            raise Problem('Ошибка чтения S3. Проверьте права и адрес.') from None
        return closing(body)

    def put(self, key, src, checksum, size):
        require(size <= 5*1024**3, 'Используйте диск для файла больше 5 ГиБ.')
        try:
            self.client.put_object(**self.location(key), Body=src, ContentLength=size, IfNoneMatch='*')
        except Exception as error:
            # A concurrent or earlier write is acceptable only after readback.
            if getattr(error, 'response', {}).get('ResponseMetadata', {}).get('HTTPStatusCode') != 412:
                raise Problem('Ошибка записи S3. Требуется поддержка условной записи.') from None


def manifest_key(base, code):
    return f'{base.name}/manifests/{sha(code)}.json'


def verify(report, store, code):
    base, report_sha, entries = receipt(report)
    with store.open(manifest_key(base, code)) as src:
        payload = src.read(MAX_JSON+1)
    require(len(payload) <= MAX_JSON and digest(payload) == code, 'Изменён манифест.')
    index = json.loads(payload)
    require(index.get('schema') == 'SkyShelf-media/1' and index.get('report') == report_sha and
            index.get('profile') == base.name, 'Манифест другой реплики.')
    links = index['links']
    require(isinstance(links, dict) and links, 'Пустой список объектов.')
    checked = {}
    for uid, row in links.items():
        length = row['size']
        require(type(length) is int and length > 0 and uid in entries
                and row == dict(entries[uid], size=length), 'Неверная связь объекта и записи.')
        key = row['key']
        if key not in checked:
            with store.open(key) as src:
                validate(src, row['sha256'], length)
            checked[key] = length
        require(checked[key] == length, 'Противоречивый размер объекта.')
    return len(links)


def select(report, ids, threshold):
    base, report_sha, entries = receipt(report)
    require(threshold >= 0, 'Порог должен быть неотрицательным.')
    require(set(ids).issubset(entries), 'Выбранного ID нет среди медиа в ведомости.')
    private_folder(base, base/'media')
    selected = {}
    for uid in sorted(set(ids) or entries):
        row = entries[uid]
        path = base/row['path']
        regular(path)
        size = path.stat().st_size
        if size < threshold:
            continue
        require(size > 0 and verified(path, row['sha256'], size),
                'Исходник изменён. Сначала проверьте реплику.')
        selected[uid] = dict(row, size=size)
    require(selected, 'Нет подходящих медиафайлов. Проверьте порог размера.')
    return base, dict(schema='SkyShelf-media/1', profile=base.name, report=report_sha, links=selected)


def upload(report, store, base, index):
    payload = canonical(index)
    require(len(payload) <= MAX_JSON, 'Слишком большой манифест. Выберите часть записей.')
    code = digest(payload)
    seen = set()
    for row in index['links'].values():
        key = row['key']
        if key in seen:
            continue
        source = base/row['path']
        private_folder(base, source.parent)
        regular(source)
        with source.open('rb') as src:
            store.put(key, src, row['sha256'], row['size'])
        with store.open(key) as src:
            validate(src, row['sha256'], row['size'])
        seen.add(key)
    require(receipt(report)[1] == index['report'], 'Ведомость изменилась.')
    store.put(manifest_key(base, code), io.BytesIO(payload), code, len(payload))
    verify(report, store, code)
    return code


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('report', type=Path)
    parser.add_argument('store', help='Отдельный каталог или s3://bucket/prefix')
    parser.add_argument('--endpoint', help='HTTPS-адрес совместимого сервиса S3')
    parser.add_argument('--id', action='append', default=[], help='Можно указать несколько раз')
    parser.add_argument('--min-mib', type=int, help='По умолчанию 100 МиБ')
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--verify', metavar='SHA256')
    group.add_argument('--apply', action='store_true')
    args = parser.parse_args(argv)
    remote = args.store.startswith('s3://')
    require(remote or (not args.endpoint and '://' not in args.store), 'Нужен каталог или S3.')
    if args.verify:
        require(not args.id and args.min_mib is None, 'Проверяйте весь манифест без фильтров.')
        base = receipt(args.report)[0]
    else:
        minimum = 100 if args.min_mib is None else args.min_mib
        base, index = select(args.report, args.id, minimum * 1024**2)
        objects = {row['key']: row['size'] for row in index['links'].values()}
        print('Записей', len(index['links']), '· уникальных объектов', len(objects), '· байт', sum(objects.values()))
        for uid, row in index['links'].items():
            print(uid, row['size'])
        if not args.apply:
            print('Только план. Для копирования повторите с --apply.')
            return
    store = S3(args.store, args.endpoint) if remote else Disk(args.store, base)
    if args.verify:
        print('Проверено связей', verify(args.report, store, args.verify))
    else:
        print('Проверенный манифест', upload(args.report, store, base, index))


if __name__ == '__main__':
    try:
        main()
    except Problem as error:
        sys.exit(str(error))
    except Exception:
        sys.exit('Проверьте формат ведомости, доступ к хранилищу и свободное место.')
