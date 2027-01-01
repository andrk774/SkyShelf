"""Package locally signed public builds and verify downloaded GitHub release assets."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
GRADLE = (ROOT / 'app/build.gradle').read_text(encoding='utf-8')
VERSION = re.search(r"versionName '([0-9.]+)'", GRADLE)[1]
CODE = re.search(r"versionCode (\d+)", GRADLE)[1]
BUILD_TOOLS = re.search(r'buildToolsVersion "([0-9.]+)"', GRADLE)[1]
# Public SHA-256 fingerprint of the SkyShelf 1.0 and 1.1 signing certificate.
CERT = '8180d81b16002c6a0bdd6f66998ecfcc2a1fe2a2a625ee1e1950388b4ffb78b0'
FLAVORS = ('hub', 'offline')
SERVER = f'SkyShelf-Server-{VERSION}.zip'
PREFIX = 'SkyShelf-Server/'
SERVER_PATHS = ('compose.yaml', '.dockerignore', '.gitignore', '.gitattributes', 'SERVER.md',
                'server', 'app/src/main/assets/core.js', 'app/src/main/assets/drone.svg')
APKS = {f: f'SkyShelf-{VERSION}-{f}.apk' for f in FLAVORS}
FILES = [*APKS.values(), SERVER]


def require(check, reason):
    if not check:
        raise SystemExit(reason)


def tool(name):
    sdk = os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT')
    if not sdk:
        return name
    suffix = ('.bat' if name == 'apksigner' else '.exe') if os.name == 'nt' else ''
    return str(Path(sdk) / 'build-tools' / BUILD_TOOLS / (name + suffix))


def output(*cmd):
    return subprocess.check_output(cmd, cwd=ROOT, text=True, encoding='utf-8')


def check_apk(path, flavor):
    signature = output(tool('apksigner'), 'verify', '--verbose', '--print-certs', path)
    digests = re.findall(r'^Signer #\d+ certificate SHA-256 digest: (\w+)$', signature, re.M)
    require(digests == [CERT], f'{path.name}: unexpected signing certificate')
    for scheme in ('v2', 'v3'):
        require(re.search(rf'^Verified using {scheme} .*: true$', signature, re.M),
                f'{path.name}: missing {scheme} signature')
    output(tool('zipalign'), '-c', '-P', '16', '4', path)
    info = output(tool('aapt'), 'dump', 'badging', path)
    expected = f"package: name='app.skyshelf' versionCode='{CODE}' versionName='{VERSION}'"
    require(info.startswith(expected) and 'application-debuggable' not in info,
            f'{path.name}: wrong package, version or build type')
    requested = set(re.findall(r"^uses-permission[^:]*: name='([^']+)'", info, re.M))
    allowed = {'android.permission.INTERNET'} if flavor == 'hub' else set()
    if flavor == 'hub' and (VERSION,CODE) != ('1.1.1','3'):
        allowed.add('android.permission.ACCESS_NETWORK_STATE')
    require(requested == allowed, f'{path.name}: unexpected permissions')
    with ZipFile(path) as apk:
        require(apk.testzip() is None and len(apk.namelist()) == len(set(apk.namelist())),
                f'{path.name}: broken or ambiguous ZIP')
        require(not any(n.startswith('lib/') or n.lower().endswith(
            ('.key', '.pem', '.jks', '.env', '.keystore', '.p12')) for n in apk.namelist()),
            f'{path.name}: unexpected private or native file')
        for item in (ROOT / 'server/static').glob('planner.*'):
            if item.suffix in ('.js', '.css'):
                require(apk.read('assets/' + item.name)==item.read_bytes(), f'{path.name}: planner mismatch')
        for item in (ROOT / 'app/src/main/assets').iterdir():
            require(apk.read('assets/' + item.name) == item.read_bytes(),
                    f'{path.name}: mismatch in {item.name}')
    print(f'OK · {path.name} · v2/v3 · {VERSION} ({CODE})')


def check_server(path):
    files = set(output('git', 'ls-files', '--', *SERVER_PATHS).splitlines())
    with ZipFile(path) as archive:
        names = [n for n in archive.namelist() if not n.endswith('/')]
        require(len(names) == len(files) and set(names) == {PREFIX + f for f in files},
                'Unexpected server archive contents')
        for name in files:
            require(archive.read(PREFIX + name) == (ROOT / name).read_bytes(),
                    f'Wrong server file: {name}')
    print(f'OK · {path.name} · {len(files)} files')


def checksums(folder):
    return ''.join(f'{hashlib.sha256((folder / f).read_bytes()).hexdigest()}  {f}\n'
                   for f in FILES).encode('ascii')


def build(args):
    subprocess.run([sys.executable, ROOT/'tools/preflight.py', 'scan'], cwd=ROOT, check=True)
    require(not output('git', 'status', '--porcelain', '--untracked-files=no'),
            'Commit tracked changes before packaging')
    require(args.keystore.is_file() and args.password_file.is_file(), 'Missing signing files')
    args.folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(not any(args.folder.iterdir()), 'Use an empty output directory')
    for flavor in FLAVORS:
        apk = args.apk_dir / flavor / 'release' / f'app-{flavor}-release-unsigned.apk'
        subprocess.run([tool('apksigner'), 'sign', '--ks', args.keystore,
                        '--ks-pass', 'file:' + str(args.password_file),
                        '--v4-signing-enabled', 'false',
                        '--out', args.folder / APKS[flavor], apk], check=True)
    subprocess.run(['git', 'archive', '--format=zip', '--prefix='+PREFIX,
                    '-o', (args.folder / SERVER).resolve(), 'HEAD', '--', *SERVER_PATHS],
                   cwd=ROOT, check=True)
    (args.folder / 'SHA256SUMS').write_bytes(checksums(args.folder))


def verify(folder):
    require(all(p.is_file() and not p.is_symlink() for p in folder.iterdir()),
            'Only regular files are allowed')
    require({p.name for p in folder.iterdir()} == set(FILES + ['SHA256SUMS']),
            'Release must contain only two APKs, server ZIP and SHA256SUMS')
    require((folder / 'SHA256SUMS').read_bytes() == checksums(folder), 'Checksum mismatch')
    for flavor in FLAVORS:
        check_apk(folder / APKS[flavor], flavor)
    check_server(folder / SERVER)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    cmds = parser.add_subparsers(dest='command', required=True)
    pack = cmds.add_parser('pack')
    pack.add_argument('--apk-dir', type=Path, default=ROOT/'app/build/outputs/apk')
    pack.add_argument('--keystore', type=Path, required=True)
    pack.add_argument('--password-file', type=Path, required=True)
    for command in (pack, cmds.add_parser('verify')):
        command.add_argument('folder', type=Path)
    args = parser.parse_args()
    if args.command == 'pack':
        build(args)
    verify(args.folder)
