"""SkyShelf PC. Convert a folder of SkyShelf CSV logs, or check a local SHA-256 catalog."""
import argparse
import errno
from contextlib import closing, contextmanager
import hashlib
import json
import math
import os
from pathlib import Path, PurePosixPath, PureWindowsPath
import re
import sqlite3
import stat
import sys
import tempfile

HEADER = b'timestamp_ms,lat,lon,altitude_m,speed_m_s,battery_pct,voltage_v,temp_c,satellites,pitch_deg'
NUMBER = re.compile(rb'-?[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?')
CHUNK = 64 * 1024
LINE = 4096
MAX_ROWS = 3600
MANIFEST = 'SHA256.jsonl'
MAGIC = b'{"format":"SkyShelf-SHA256/1"}\n'


def record(values):
    # JSON escaping makes filenames data, including control characters and quotes.
    return (json.dumps(values,ensure_ascii=True,separators=(',',':'))+'\n').encode('ascii')


def display(path, message):
    print(json.dumps(str(path),ensure_ascii=False),message,flush=True)


def root_dir(path):
    if path.is_symlink() or not path.is_dir():
        raise ValueError('Нужна папка без символьной ссылки.')
    return path.resolve(strict=True)


def entries(folder, depth=0):
    """No file list in RAM. Do not follow links or Windows junctions."""
    if depth >= 64:
        raise ValueError('Глубина папок больше 64.')
    with os.scandir(folder) as stream:
        for item in stream:
            path = Path(item.path)
            try:
                info = item.stat(follow_symlinks=False)
                if (stat.S_ISLNK(info.st_mode)
                        or getattr(info,'st_file_attributes',0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
                    yield path, 'ссылка пропущена'
                elif stat.S_ISDIR(info.st_mode):
                    yield from entries(path,depth+1)
                elif stat.S_ISREG(info.st_mode):
                    yield path, None
                else:
                    yield path, 'специальный файл пропущен'
            except OSError as exc:
                yield path, os.strerror(exc.errno) if exc.errno else 'ошибка чтения'


@contextmanager
def stable(path):
    """Open a regular file and reject edits detected during the read."""
    before = path.lstat()
    if not stat.S_ISREG(before.st_mode):
        raise ValueError('Нужен обычный файл.')
    with path.open('rb',buffering=CHUNK) as src:
        if not os.path.samestat(before,os.fstat(src.fileno())):
            raise ValueError('Файл подменён перед чтением.')
        yield src
        after = path.lstat()
        if (not os.path.samestat(before,after) or before.st_size != after.st_size
                or before.st_mtime_ns != after.st_mtime_ns):
            raise ValueError('Файл изменился во время чтения.')


def number(token):
    if not token:
        return None
    if not NUMBER.fullmatch(token):
        raise ValueError('ожидалось десятичное число')
    value = float(token)
    if not math.isfinite(value):
        raise ValueError('число вне диапазона')
    return value


def row(raw, previous, no_gps):
    cells = raw.split(b',',10)
    if len(cells)!=10:
        raise ValueError('нужно ровно десять полей')
    parsed = [number(token) for token in cells]
    stamp, lat, lon = parsed[:3]
    if stamp is None or not stamp.is_integer() or not previous < stamp <= 8640000000000000:
        raise ValueError('нужна возрастающая целая метка времени в миллисекундах')
    if lat is not None or lon is not None:
        if (lat is None or lon is None or abs(lat)>90 or abs(lon)>180 or (lat==0 and lon==0)):
            raise ValueError('нужна корректная пара координат либо два пустых поля')
    if parsed[5] is not None and not 0 <= parsed[5] <= 100:
        raise ValueError('заряд вне 0…100')
    if any(x is not None and abs(x)>1e6 for x in parsed[3:]):
        raise ValueError('показание вне диапазона')
    if no_gps:
        parsed[1:3] = [None,None]
    # Normalise very long literals so even a full 3600-row part fits the app.
    values = ('' if v is None else str(int(v)) if v.is_integer() else repr(v) for v in parsed)
    return int(stamp), (','.join(values)+'\r\n').encode('ascii')


def samples(src, no_gps=False):
    previous = -1
    header = False
    gap = None
    line = 0
    while True:
        raw = src.readline(LINE+1)
        if not raw:
            break
        line += 1
        if len(raw)>LINE:
            raise ValueError(f'Строка {line} длиннее {LINE} байт.')
        raw = raw.removesuffix(b'\n').removesuffix(b'\r')
        if not header:
            if line == 1:
                raw = raw.removeprefix(b'\xef\xbb\xbf')
            if not raw.strip():
                continue
            if raw.lstrip()!=HEADER:
                raise ValueError(f'Строка {line}. Нужен заголовок SkyShelf CSV.')
            header = True
            continue
        if not raw.strip():
            gap = gap or line
            continue
        if gap:
            raise ValueError(f'Строка {gap}. Пропуск внутри таблицы.')
        try:
            previous, normal = row(raw,previous,no_gps)
        except ValueError as exc:
            raise ValueError(f'Строка {line}. {exc}.') from exc
        yield previous, normal
    if previous<0:
        raise ValueError('Нет точек полёта.')


def convert(source, staging, limit=MAX_ROWS, no_gps=False):
    if not 1 <= limit <= MAX_ROWS:
        raise ValueError('Допустимый размер части от 1 до 3600.')
    total = parts = 0
    with stable(source) as src, (staging/'parts.jsonl').open('xb') as index:
        stream = samples(src,no_gps)
        first = next(stream)
        while first is not None:
            parts += 1
            name = f'part-{parts:06d}.csv'
            start = first[0]
            with (staging/name).open('xb') as dst:
                dst.write(HEADER+b'\r\n')
                for count in range(1,limit+1):
                    end, data = first
                    dst.write(data)
                    first = next(stream,None)
                    if first is None:
                        break
            total += count
            index.write(record(dict(file=name,rows=count,first_ms=start,last_ms=end)))
    return dict(parts=parts,rows=total)


def safe_path(value):
    if not isinstance(value,str) or not value or '\\' in value or '\0' in value:
        raise ValueError('Недопустимый путь в каталоге.')
    path = PurePosixPath(value)
    if (not path.parts or path.is_absolute() or '..' in path.parts or path.as_posix()!=value
            or PureWindowsPath(value).drive):
        raise ValueError('Каталог должен содержать только относительные пути.')
    return value


def fingerprint(path):
    state = hashlib.sha256()
    size = 0
    with stable(path) as src:
        for block in iter(lambda:src.read(CHUNK),b''):
            size += len(block)
            state.update(block)
    return size,state.hexdigest()


def catalog(folder, output):
    root = root_dir(folder)
    output = output.parent.resolve(strict=True)/output.name
    if output.exists() or output.is_symlink():
        raise ValueError('Укажите новое имя для каталога SHA-256.')
    count = 0
    seal = hashlib.sha256()
    fd,temp = tempfile.mkstemp(dir=output.parent,prefix='.catalog-')
    try:
        with os.fdopen(fd,'wb') as dst:
            dst.write(MAGIC)
            for path,reason in entries(root):
                if path in (output,Path(temp)):
                    continue
                name = safe_path(path.relative_to(root).as_posix())
                if reason:
                    raise ValueError(f'Проверьте {json.dumps(name)}. {reason}.')
                size,sha = fingerprint(path)
                data = record(dict(path=name,size=size,sha256=sha))
                if len(data)>CHUNK:
                    raise ValueError('Слишком длинный путь для каталога.')
                dst.write(data)
                seal.update(data)
                count += 1
            dst.write(record(dict(files=count,entries_sha256=seal.hexdigest())))
            dst.flush()
            os.fsync(dst.fileno())
        os.link(temp,output)
    finally:
        Path(temp).unlink(missing_ok=True)
    print('В каталоге SHA-256 файлов',count)


def load_index(src,db):
    if src.readline(CHUNK+1)!=MAGIC:
        raise ValueError('Нужен каталог SkyShelf-SHA256/1.')
    db.execute('PRAGMA cache_size=-256')
    db.execute('CREATE TABLE files(path TEXT PRIMARY KEY,size INTEGER,sha TEXT) WITHOUT ROWID')
    seal = hashlib.sha256()
    count = 0
    while True:
        line = src.readline(CHUNK+1)
        if not line or len(line)>CHUNK or not line.endswith(b'\n'):
            raise ValueError('Повреждённая или неполная ведомость.')
        item = json.loads(line)
        if not isinstance(item,dict):
            raise ValueError('Нужна запись каталога.')
        if 'files' in item:
            if (item != dict(files=count,entries_sha256=seal.hexdigest()) or src.read(1)):
                raise ValueError('Контрольная сумма ведомости отличается.')
            return
        if (set(item)!={'path','size','sha256'} or type(item['size']) is not int
                or not 0<=item['size']<2**63 or not isinstance(item['sha256'],str)
                or not re.fullmatch('[a-f0-9]{64}',item['sha256'])):
            raise ValueError('Неверная запись каталога.')
        name = safe_path(item['path'])
        db.execute('INSERT INTO files VALUES (?,?,?)',(name,item['size'],item['sha256']))
        count += 1
        seal.update(line)


def verify(folder, manifest):
    # Only open paths discovered locally. The catalog is never a source of paths to read.
    root = root_dir(folder)
    manifest = manifest.parent.resolve(strict=True)/manifest.name
    failed = good = 0
    with closing(sqlite3.connect('')) as db:
        with stable(manifest) as src:
            load_index(src,db)
        for path,reason in entries(root):
            if path == manifest:
                continue
            name = path.relative_to(root).as_posix()
            old = db.execute('SELECT size,sha FROM files WHERE path=?',(name,)).fetchone()
            db.execute('DELETE FROM files WHERE path=?',(name,))
            if reason is None and old is None:
                reason = 'добавлен'
            if reason is None:
                try:
                    if fingerprint(path)!=old:
                        reason = 'изменён'
                except (ValueError,OSError):
                    reason = 'ошибка чтения или изменение при чтении'
            if reason:
                display(name,reason)
                failed += 1
            else:
                good += 1
        for (name,) in db.execute('SELECT path FROM files'):
            display(name,'отсутствует')
            failed += 1
    print('Совпадений',good,'· расхождений',failed)
    return 2 if failed else 0


def import_queue(folder, destination, limit=MAX_ROWS, no_gps=False):
    root = root_dir(folder)
    if destination.is_symlink() or destination.exists():
        raise ValueError('Нужна новая папка результата.')
    destination = destination.resolve()
    if destination == root or root in destination.parents:
        raise ValueError('Расположите результат вне исходной папки.')
    if not 1<=limit<=MAX_ROWS:
        raise ValueError('Допустимый размер части от 1 до 3600.')
    destination.mkdir(mode=0o700)
    good = bad = 0
    with (destination/'results.jsonl').open('xb') as report:
        for source,reason in entries(root):
            if not reason and source.suffix.lower()!='.csv':
                continue
            name = source.relative_to(root).as_posix()
            result = dict(source=name,no_gps=no_gps)
            if reason is None:
                target = destination/f'flight-{good+bad+1:06d}'
                try:
                    with tempfile.TemporaryDirectory(dir=destination,prefix='.partial-') as staging:
                        overview = convert(source,Path(staging),limit,no_gps)
                        Path(staging).rename(target)
                except ValueError as exc:
                    reason = str(exc)
                except OSError as exc:
                    if exc.errno in (errno.ENOSPC,getattr(errno,'EDQUOT',errno.ENOSPC)):
                        raise
                    reason = 'Ошибка доступа или записи файла'
            if reason:
                bad += 1
                result.update(status='error',reason=reason)
                display(name,reason)
            else:
                good += 1
                result.update(status='ok',folder=target.name,**overview)
                display(name,f"→ {target.name} · строк {overview['rows']} · частей {overview['parts']}")
            report.write(record(result))
            report.flush()
    catalog(destination,destination/MANIFEST)
    print('Принято',good,'· пропущено',bad)
    if not good and not bad:
        print('Файлов CSV нет.')
    return 0 if good and not bad else 2


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__)
    commands = cli.add_subparsers(dest='command',required=True)
    queue = commands.add_parser('import',help='Импортировать все CSV из дерева папок')
    queue.add_argument('folder',type=Path)
    queue.add_argument('destination',type=Path)
    queue.add_argument('--rows',type=int,default=MAX_ROWS)
    queue.add_argument('--no-gps',action='store_true',help='Очистить координаты после проверки')
    for op in ('catalog','verify'):
        parser = commands.add_parser(op)
        parser.add_argument('folder',type=Path)
        parser.add_argument('manifest',type=Path)
    args = cli.parse_args(argv)
    if args.command=='import':
        return import_queue(args.folder,args.destination,args.rows,args.no_gps)
    if args.command=='catalog':
        catalog(args.folder,args.manifest)
        return 0
    return verify(args.folder,args.manifest)


if __name__=='__main__':
    try:
        sys.exit(main())
    except (ValueError,OSError,sqlite3.Error,RecursionError) as error:
        print('Ошибка.',error,file=sys.stderr)
        sys.exit(1)

