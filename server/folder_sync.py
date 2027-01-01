"""Explicit per-folder exchange with Hub. This is separate from the read-only replica."""
import argparse
from contextlib import contextmanager
from getpass import getpass, GetPassWarning
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import stat
import sys
import warnings

if __package__:
    from . import replica
else:
    import replica

Problem = replica.Problem
MAX_REQUEST = 2 * 1024**2
MODES = ('off','receive','send','both')


class Exchange(replica.Client):
    """Writes are limited to creating archive items. No delete, patch or arbitrary URL."""
    def __init__(self, args):
        super().__init__(args.url,args.ca)
        self.space=args.workspace
        self.zone=args.zone
        self.allowed={k for k in replica.CATEGORIES if args.apply and getattr(args,k) in ('send','both')}

    def login(self, name, password):
        response=self.data('/login',dict(username=name,password=password,device='SkyShelf Folder Sync'))
        if not re.fullmatch('[a-zA-Z0-9_-]{16,256}',response['token']):
            raise Problem('Некорректный ответ входа.')
        self.token=response['token']
        return replica.identifier(response['user']['id'])

    def logout(self):
        if self.token is None:
            return
        try:
            self.data('/logout',{})
        except (Problem,OSError):
            print('Завершите сеанс SkyShelf Folder Sync в Hub.',file=sys.stderr)
        finally:
            self.token=None

    def send(self, kind, value, key=None, offset=0):
        if not self.token or kind not in self.allowed:
            raise Problem('Передача запрещена для этой папки.')
        headers={'Authorization':'Bearer '+self.token,'X-Sky-Workspace':self.space,
                 'Accept-Encoding':'identity'}
        if self.zone:
            headers['X-Sky-Time-Zone']=self.zone
        if key is None:
            path='/api/uploads' if kind in replica.EXTENSIONS else '/api/'+kind
            if kind in replica.EXTENSIONS and value['kind']!=kind:
                raise Problem('Тип файла не совпадает с папкой.')
            method='POST'
            headers['Content-Type']='application/json'
            payload=replica.canonical(value)
        else:
            if kind not in replica.EXTENSIONS or type(offset) is not int or offset<0:
                raise Problem('Проверьте смещение блока.')
            path='/api/uploads/'+replica.identifier(key)+'?offset='+str(offset)
            method='PUT'
            headers['Content-Type']='application/octet-stream'
            payload=value
        if not 0<len(payload)<=MAX_REQUEST:
            raise Problem('Неверный объём отправляемых данных.')
        connection=http.client.HTTPSConnection(self.host,self.port,timeout=60,context=self.context)
        try:
            connection.request(method,path,body=payload,headers=headers)
            response=connection.getresponse()
            if response.status!=200:
                raise Problem(f'Сервер отклонил передачу, HTTP {response.status}.')
            raw=response.read(MAX_REQUEST+1)
            if len(raw)>MAX_REQUEST:
                raise Problem('Слишком большой ответ сервера.')
            return json.loads(raw)
        except (OSError,http.client.HTTPException) as error:
            raise Problem('Нет подтверждения передачи. Проверьте каталог и повторите план.') from error
        finally:
            connection.close()


@contextmanager
def source_file(root,path):
    replica.private_folder(root,path.parent)
    original=path.lstat()
    if not stat.S_ISREG(original.st_mode) or original.st_nlink!=1 or path.resolve()!=path:
        raise Problem('Исходящий файл должен быть обычным файлом без ссылок.')
    flags=os.O_RDONLY|getattr(os,'O_BINARY',0)|getattr(os,'O_NOFOLLOW',0)|getattr(os,'O_NONBLOCK',0)
    with os.fdopen(os.open(path,flags),'rb') as stream:
        current=os.fstat(stream.fileno())
        if not os.path.samestat(original,current) or current.st_nlink!=1 or not current.st_size:
            raise Problem('Файл изменён, пуст или открыт по ссылке.')
        yield stream,current.st_size


def route_key(data):
    return data['name'].strip(),tuple((p['lat'],p['lon']) for p in data['points'])


def check_space(row,space):
    if row.get('workspace','family')!=space:
        raise Problem('Такой объект уже есть в другом пространстве. Перенесите запись через Hub.')


def push_file(api, stream, size, name, kind, sums, args):
    digest=hashlib.sha256()
    while block:=stream.read(replica.BLOCK):
        digest.update(block)
    sha=digest.hexdigest()
    if sha in sums:
        check_space(sums[sha],args.workspace)
        return
    print('Отправка',kind,repr(name),size,'байт',sha)
    if not args.apply:
        return
    state=api.send(kind,dict(kind=kind,name=name,size=size,sha256=sha))
    if 'file' not in state:
        key=replica.identifier(state['id'])
        received,chunk=state['received'],state['chunk']
        if (type(received) is not int or type(chunk) is not int or not 0<chunk<=MAX_REQUEST
                or not 0<=received<size or received%chunk or state['size']!=size):
            raise Problem('Неверные параметры продолжения загрузки.')
        stream.seek(received)
        while received<size:
            count=min(chunk,size-received)
            block=stream.read(count)
            if len(block)!=count:
                raise Problem('Исходный файл изменился при передаче.')
            state=api.send(kind,block,key,received)
            received+=count
            if state['received']!=received:
                raise Problem('Сервер подтвердил неверное смещение.')
    result=state['file']
    check_space(result,args.workspace)
    if result['size']!=size or result['sha256']!=sha or result['kind']!=kind:
        raise Problem('Контрольная сумма, тип или длина не совпадают.')
    sums[sha]=result


def push_json(api, stream, size, name, kind, routes, args):
    field='rows' if kind=='flights' else 'points'
    if size>MAX_REQUEST:
        raise Problem('Размер JSON превышает 2 МиБ.')
    data=json.loads(stream.read(MAX_REQUEST+1))
    if (not isinstance(data,dict) or set(data)!={'name',field} or not isinstance(data['name'],str)
            or not data['name'].strip() or not isinstance(data[field],list) or not data[field]):
        raise Problem('Проверьте поля JSON, разрешены только name и '+field+'.')
    data['name']=data['name'].strip()
    if kind=='routes' and route_key(data) in routes:
        return
    print('Отправка',kind,repr(name),size,'байт')
    if not args.apply:
        return
    result=api.send(kind,data)
    check_space(result,args.workspace)
    if kind=='routes':
        if route_key(result)!=route_key(data):
            raise Problem('Получен другой маршрут.')
        routes.add(route_key(result))
    else:
        # Flight identity comes from immutable samples; never overwrite an edited title or note.
        key=replica.identifier(result['id'],flight=True)
        if api.data('/flights/'+key)['rows']!=data['rows']:
            raise Problem('Сервер вернул другой набор точек.')


def run(api,owner,args):
    if args.folder.is_symlink():
        raise Problem('Выберите каталог без ссылок.')
    root=args.folder.resolve()
    if root.exists() and not root.is_dir():
        raise Problem('Путь обмена должен быть каталогом.')
    base=root/replica.digest((api.origin+'/'+replica.identifier(owner)).encode())[:24]/args.workspace
    replica.private_folder(root,base)
    print('Обмен' if args.apply else 'Предпросмотр',base)
    kinds=[k for k in replica.CATEGORIES if getattr(args,k)!='off']
    if args.workspace=='work' and api.data('/workspaces')!=['family','work']:
        raise Problem('Обновите Hub перед обменом с рабочим пространством.')
    remote=replica.catalog(api,kinds)
    routes={route_key(r.row) for r in remote if r.kind=='routes' and r.row.get('workspace','family')==args.workspace}
    for kind in kinds:
        mode=getattr(args,kind)
        print(kind,mode)
        if mode not in ('send','both'):
            continue
        outbox=base/kind/'outbox'
        replica.private_folder(root,outbox)
        if args.apply:
            outbox.mkdir(mode=0o700,parents=True,exist_ok=True)
            replica.private_folder(root,outbox)
        if not outbox.exists():
            continue
        sums={r.sha:r.row for r in remote if r.kind==kind}
        for path in sorted(outbox.iterdir()):
            if path.name.startswith('.') or path.suffix.lower().lstrip('.') not in replica.EXTENSIONS.get(kind,('json',)):
                continue
            with source_file(root,path) as (stream,size):
                if kind in replica.EXTENSIONS:
                    push_file(api,stream,size,path.name,kind,sums,args)
                else:
                    push_json(api,stream,size,path.name,kind,routes,args)
    receive=[k for k in kinds if getattr(args,k) in ('receive','both')]
    if args.apply and any(getattr(args,k)=='both' for k in kinds):
        remote=replica.catalog(api,receive)
    for item in remote:
        if item.kind not in receive or item.row.get('workspace','family')!=args.workspace:
            continue
        if item.locate(root,base):
            continue
        print('Получение',item.kind,item.key,item.size,'байт')
        if args.apply:
            if replica.free_space(root)-item.size<args.reserve_mib*1024**2:
                raise Problem('Не хватает свободного места с учётом резерва.')
            item.fetch(api,root,base)
    return 0


def arguments(argv=None):
    parser=argparse.ArgumentParser(description='Папки SkyShelf. По умолчанию только план без записи.')
    parser.add_argument('url')
    parser.add_argument('folder',type=Path)
    parser.add_argument('--ca',type=Path,required=True)
    parser.add_argument('--apply',action='store_true')
    parser.add_argument('--workspace',choices=('family','work'),default='family')
    parser.add_argument('--zone',help='Пояс IANA для новых журналов, например Europe/Paris')
    parser.add_argument('--reserve-mib',type=replica.positive,default=16)
    for kind in replica.CATEGORIES:
        parser.add_argument('--'+kind,choices=MODES,default='off')
    args=parser.parse_args(argv)
    if args.zone and not re.fullmatch('[a-zA-Z][a-zA-Z0-9_+/-]{0,63}',args.zone):
        parser.error('Проверьте часовой пояс.')
    if not any(getattr(args,kind)!='off' for kind in replica.CATEGORIES):
        parser.error('Выберите хотя бы одну папку и направление.')
    return args


def main():
    args=arguments()
    api=Exchange(args)
    if not sys.stdin.isatty():
        raise Problem('Нужен интерактивный терминал.')
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error',GetPassWarning)
            try:
                owner=api.login(input('Имя пользователя > ').strip(),getpass('Пароль > '))
            except (GetPassWarning,EOFError):
                raise Problem('Нужен терминал со скрытым вводом пароля.') from None
        return run(api,owner,args)
    finally:
        api.logout()


if __name__=='__main__':
    try:
        sys.exit(main())
    except Problem as error:
        print(error,file=sys.stderr)
        sys.exit(1)
    except KeyboardInterrupt:
        sys.exit(130)
    except (OSError,ValueError,TypeError,KeyError,AttributeError,RecursionError,IndexError):
        print('Проверьте формат, доступ к файлам и состояние архива.',file=sys.stderr)
        sys.exit(1)
