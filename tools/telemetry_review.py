"""Private, offline telemetry summary for SkyShelf JSON and user-supplied JSONL."""
import argparse
from contextlib import nullcontext
import json
import os
from pathlib import Path
import sys

MAX = 4 * 1024 * 1024
# Only public constant names in app/src/main/assets/equipment.js may be printed.
PUBLIC = frozenset("""
EMPTY_APP_KEY INVALID_APP_KEY APP_KEY_INVALID_PLATFORM APP_KEY_NOT_EXIST
APP_KEY_BLOCKED BUNDLE_NOT_MATCH COULD_NOT_CONNECT_TO_INTERNET HTTP_TIMEOUT
MAX_ACTIVATION_COUNT_REACHED INVALID_METADATA
""".split())
PREFIXES = ('Регистрация не удалась · Ошибка DJI · ', 'Ошибка DJI · ',
            'Ошибка регистрации DJI 4 • ')
GPS = ('valid','missing','latitude_only','longitude_only','invalid','unconfirmed')
STATES = ('active','cleared','unknown')


def require(valid):
    if not valid:
        raise ValueError('Некорректная запись или превышен лимит отчёта.')


def identifier(value):
    require(type(value) in (str,int))
    text = str(value).strip()
    require(0 < len(text) <= 256)
    return text


def device_id(item):
    # Use only explicit identifiers. A model or a filename is not a device ID.
    for key in ('serial','serialNumber','sn','device_id'):
        if item.get(key) not in (None,''):
            return identifier(item[key])
    return None


def position(lat,lon,pending=False):
    if lat is None and lon is None:
        return 'missing'
    for value,limit in ((lat,90),(lon,180)):
        if value is not None and (type(value) not in (float,int) or not -limit <= value <= limit):
            return 'invalid'
    if lon is None:
        return 'latitude_only'
    if lat is None:
        return 'longitude_only'
    if lat==0 and lon==0:
        return 'invalid'
    return 'unconfirmed' if pending else 'valid'


def family(value):
    return {'4':'4','5':'5','4.18':'4','5.21.0':'5'}.get(str(value),'unknown')


class Review:
    def __init__(self):
        self.devices = {}
        self.records = 0
        self.unclassified = 0
        self.groups = 0

    def add(self, item):
        require(isinstance(item,dict))
        if 'schema' in item:
            require(item['schema']=='SkyShelf/1' and isinstance(item.get('track'),dict))
            item = item['track']
        identity = device_id(item)
        if identity not in self.devices:
            require(len(self.devices)<256)
            alias = 'unknown' if identity is None else f'D-{len(self.devices)+1:03d}'
            self.devices[identity] = dict(device=alias, gps=dict.fromkeys(GPS,0), warnings={})
        device = self.devices[identity]
        gps = device['gps']
        sdk = family(item.get('family'))
        recognized = False
        self.records += 1
        if 'rows' in item:
            rows = item['rows']
            require(isinstance(rows,list) and rows)
            for sample in rows:
                require(isinstance(sample,list) and len(sample)==10)
                gps[position(sample[1],sample[2])] += 1
            recognized = True
        if 'lat' in item or 'lon' in item or 'gpsFix' in item or 'gpsPending' in item:
            gps[position(item.get('lat'),item.get('lon'),
                         item.get('gpsPending') or item.get('gpsFix') is False)] += 1
            recognized = True
        if 'connected' in item:
            require(type(item['connected']) is bool)
            recognized = True
            if not item['connected']:
                # Loss of contact is not evidence that a warning was cleared.
                for group in device['warnings'].values():
                    if group['state']=='active':
                        group['state']='unknown'
        if 'connection' in item:
            # Saved "Сохранить обезличенную сводку" in equipment.js.
            value = item['connection']
            require(isinstance(value,str))
            fields = value.split(' · ')
            require(len(fields)==4 and fields[0]=='SkyShelf' and fields[1].startswith('MSDK '))
            if fields[3] in PUBLIC:
                self.warning(device,family(fields[1][5:]),dict(code=fields[3]))
            else:
                self.unclassified += 1
            recognized = True
        if 'warnings' in item or 'warning' in item or 'sdk_code' in item:
            require(sum(k in item for k in ('warnings','warning','sdk_code'))==1)
            events = item.get('warnings',[item.get('warning')])
            if 'sdk_code' in item:
                events = [dict(item,code=item['sdk_code'])]
            require(isinstance(events,list))
            for event in events:
                self.warning(device,sdk,event)
            recognized = True
        elif 'status' in item:
            text = item['status']
            require(isinstance(text,str))
            for prefix in PREFIXES:
                if text.startswith(prefix):
                    code = text[len(prefix):].strip()
                    if code in PUBLIC or ('Ошибка DJI · ' in prefix and 0<len(code)<=256):
                        self.warning(device,sdk,dict(code=code))
                    else:
                        self.unclassified += 1
                    break
            recognized = True
        require(recognized)

    def warning(self,device,sdk,event):
        require(isinstance(event,dict) and 'code' in event)
        code = identifier(event['code'])
        state = event.get('state','unknown')
        if 'active' in event:
            require(type(event['active']) is bool and 'state' not in event)
            state = 'active' if event['active'] else 'cleared'
        require(state in STATES)
        key = (sdk,code)
        groups = device['warnings']
        if key not in groups:
            require(self.groups<4096)
            self.groups += 1
            groups[key] = dict(observations=0,active_reports=0,clear_reports=0,state='unknown')
        group = groups[key]
        group['observations'] += 1
        if state=='active':
            group['active_reports'] += 1
        elif state=='cleared':
            group['clear_reports'] += 1
        group['state'] = state

    def summary(self):
        require(self.records)
        aliases = {}
        devices = []
        for source in self.devices.values():
            warnings = []
            for (sdk,code),group in source['warnings'].items():
                if code in PUBLIC and code not in self.devices:
                    safe = code
                else:
                    safe = aliases.setdefault((sdk,code),f'C-{len(aliases)+1:03d}')
                warnings.append(dict(sdk=sdk,code=safe,**group))
            devices.append(dict(device=source['device'],gps=source['gps'],warnings=warnings))
        reasons = {
            'valid':'Получена пара координат.',
            'missing':'Обе координаты отсутствуют. Метка скрыта.',
            'latitude_only':'Есть только широта. Для метки нужна и долгота.',
            'longitude_only':'Есть только долгота. Для метки нужна и широта.',
            'invalid':'Некорректная позиция. Метка скрыта.',
            'unconfirmed':'Ожидается подтверждение GPS. Метка скрыта.'
        }
        return dict(schema='SkyShelf/telemetry-summary/1',records=self.records,
                    unclassified=self.unclassified,devices=devices,
                    gps_notes={k:v for k,v in reasons.items() if any(d['gps'][k] for d in devices)},
                    warning_states=dict(active='Активно по последнему событию',
                                        cleared='Снято явно',unknown='Состояние не подтверждено'))


def parse(data):
    def unique(pairs):
        obj = dict(pairs)
        require(len(obj)==len(pairs))
        return obj
    def invalid(_):
        raise ValueError('Недопустимое число.')
    return json.loads(data.decode('utf-8-sig'),object_pairs_hook=unique,parse_constant=invalid)


def review(src, jsonl=False):
    result = Review()
    if jsonl:
        for number, raw in enumerate(iter(lambda:src.readline(MAX+1),b''),1):
            if len(raw)>MAX:
                raise ValueError(f'Строка {number} больше 4 МиБ.')
            if raw.strip():
                try:
                    result.add(parse(raw))
                except (ValueError,RecursionError):
                    raise ValueError(f'Проверьте строку {number}.') from None
    else:
        raw = src.read(MAX+1)
        require(len(raw)<=MAX)
        obj = parse(raw)
        for event in obj if isinstance(obj,list) else [obj]:
            result.add(event)
    return result.summary()


def main(argv=None):
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('source',help='JSON, JSONL или - для стандартного ввода')
    args.add_argument('--jsonl',action='store_true')
    args.add_argument('-o','--output',type=Path,help='Новый файл отчёта. По умолчанию вывод в терминал.')
    opts = args.parse_args(argv)
    try:
        inp = nullcontext(sys.stdin.buffer) if opts.source=='-' else open(opts.source,'rb')
        with inp as src:
            data = review(src,opts.jsonl or opts.source.lower().endswith('.jsonl'))
        if opts.output:
            fd = os.open(opts.output,os.O_CREAT|os.O_WRONLY|os.O_EXCL,0o600)
            out = os.fdopen(fd,'w',encoding='utf-8')
        else:
            out = nullcontext(sys.stdout)
        with out as dest:
            json.dump(data,dest,indent=2,allow_nan=False,ensure_ascii=False)
            dest.write('\n')
    except (ValueError,RecursionError,OSError):
        # Exceptions may carry a filename or a raw token from the user's log.
        print('Проверьте формат данных, объём и доступ к файлам. Для вывода нужно новое имя.',file=sys.stderr)
        return 1
    return 0


if __name__=='__main__':
    sys.exit(main())

