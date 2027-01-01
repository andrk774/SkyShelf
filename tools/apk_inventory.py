"""Compare non-secret build metadata with the reference for each shipped variant."""
import argparse
import hashlib
import json
import os
import re
from pathlib import Path
from subprocess import check_output
from zipfile import ZipFile
from check_16k import DJI_ARM64

BASE = Path(__file__).resolve().parent.parent
SDK = {'msdk4':'4.18','msdk5':'5.21.0','offline':None,'hub':None}


def inspect(apk, flavor, previous=False):
    aapt = Path(os.environ['ANDROID_HOME'])/'build-tools/35.0.0/aapt2'
    manifest = check_output([aapt, 'dump','xmltree','--file','AndroidManifest.xml',apk],text=True)
    permissions, exported = set(), set()
    version = code = ''
    for line in re.split(r'(?m)^\s*E: ',manifest):
        kind = line.partition(' ')[0]
        def attribute(name):
            match = re.search(r'android:'+name+r'\(0x\w+\)=(?:"([^"]*)"|(\S+))',line)
            return (match[1] or match[2] or '') if match else ''
        if kind == 'manifest':
            version,code = attribute('versionName'),attribute('versionCode')
        name = attribute('name')
        if kind.startswith('uses-permission'):
            permissions.add(name)
        if kind in ('activity','service','receiver','provider','activity-alias') and attribute('exported')=='true':
            exported.add(kind+' '+name)
        if name=='com.dji.sdk.API_KEY' and attribute('value'):
            raise SystemExit('Неожиданный ключ DJI в сборке CI')
    if 'activity app.skyshelf.MainActivity' not in exported:
        raise SystemExit('Не удалось сверить манифест')
    if previous and (version != '1.1.1' or not re.fullmatch(r'(?:0x)?0*3',code)):
        raise SystemExit('Для проверки прежней версии нужен APK 1.1.1 с versionCode 3')
    required = {'android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE'}
    if flavor == 'offline':
        required = set()
    elif flavor == 'hub' and previous:
        required = {'android.permission.INTERNET'}
    if not required.issubset(permissions) or (flavor in ('offline','hub') and permissions != required):
        raise SystemExit('Изменён доступ в сеть')
    if SDK[flavor]:
        gradle = (BASE/'app/build.gradle').read_text()
        dep = 'dji-sdk' if flavor=='msdk4' else 'dji-sdk-v5-aircraft'
        if f"com.dji:{dep}:{SDK[flavor]}'" not in gradle:
            raise SystemExit('Сверьте новую версию AAR с перечнем библиотек')
    native, sizes, hashes = [], {}, {}
    with ZipFile(apk) as package:
        for f in package.infolist():
            part = f.filename.split('/')[0] if '/' in f.filename else ('DEX' if f.filename.endswith('.dex') else 'APK')
            sizes[part] = sizes.get(part,0)+f.compress_size
            if f.filename.startswith('lib/') and f.filename.endswith('.so'):
                native.append(f.filename[4:])
                name = f.filename.split('/')[-1]
                if f.filename.startswith('lib/arm64-v8a/') and name in DJI_ARM64.get(flavor,set()):
                    with package.open(f) as source:
                        digest = hashlib.sha256()
                        for buf in iter(lambda:source.read(1024**2),b''):
                            digest.update(buf)
                    hashes[name] = digest.hexdigest()
    return dict(dji=SDK[flavor],permissions=sorted(permissions),exported=sorted(exported),
                libraries=sorted(native),compat_sha256=hashes,bytes=sizes)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('flavor',choices=SDK)
    parser.add_argument('apk',type=Path)
    parser.add_argument('--reference',type=Path,required=True)
    parser.add_argument('--record',action='store_true',help='Review the resulting JSON before committing changes.')
    parser.add_argument('--previous',action='store_true',help='Проверить 1.1.1 (код 3) перед обновлением')
    args = parser.parse_args()
    if args.previous and args.record:
        parser.error('Старую сборку нельзя назначить новым эталоном')
    current = inspect(args.apk,args.flavor,args.previous)
    if args.record:
        # Never learn exceptions from an automated build.
        if os.getenv('GITHUB_ACTIONS')=='true':
            raise SystemExit('Изменение эталона запрещено в CI')
        args.reference.write_text(json.dumps(current,indent=2,sort_keys=True)+'\n')
        return
    expected = json.loads(args.reference.read_text())
    if args.previous and args.flavor == 'hub':
        # 1.1.1 predates Wi-Fi-only sync. Keep the current reference strict by default.
        expected['permissions'] = ['android.permission.INTERNET']
    print(f"### {args.flavor} · библиотеки {len(current['libraries'])}, разрешения {len(current['permissions'])}")
    changed = False
    for field in ('dji','exported','permissions','libraries','compat_sha256'):
        if expected[field]!=current[field]:
            print('Требует проверки · '+field)
            if isinstance(current[field],list):
                print('Различия · '+', '.join(sorted(set(current[field])^set(expected[field]))))
            if field=='compat_sha256':
                print('Изменились · '+', '.join(k for k in current[field] if expected[field].get(k)!=current[field][k]))
            changed=True
    for name,count in sorted(current['bytes'].items()):
        before=expected['bytes'].get(name,0)
        warning=' · рост больше 20%' if count>before*1.2 and count-before>102400 else ''
        print(f'- {name} · {count} байт ({count-before:+}){warning}')
    if changed:
        raise SystemExit('Сверьте изменения с эталоном до выпуска')


if __name__=='__main__':
    main()
