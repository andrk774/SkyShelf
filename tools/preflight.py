"""Release checks with no write access to GitHub and no signing credentials."""
import argparse
import csv
import hashlib
import html
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import urllib.request
import xml.etree.ElementTree as ET
from zipfile import ZipFile, BadZipFile

ROOT = Path(__file__).resolve().parents[1]
REPO = 'https://github.com/andrk774/SkyShelf'
FLAVORS = ('offline', 'hub', 'msdk4', 'msdk5')
PROGRESS = ROOT / 'docs/progress-875.csv'


def ensure(ok, reason):
    if not ok:
        raise ValueError(reason)


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT)


def digest(stream, limit=None):
    h = hashlib.sha256()
    n = 0
    for block in iter(lambda: stream.read(256 * 1024), b''):
        n += len(block)
        ensure(limit is None or n <= limit, 'Превышен лимит загрузки')
        h.update(block)
    return h.hexdigest()


# Avoid printing text matches, credential suffixes or glob-expanded values.
PATTERNS = {
    'приватный ключ': rb'-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----',
    'токен GitHub': rb'\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{40,})',
    'ключ доступа AWS': rb'\b(?:AKIA|ASIA)[0-9A-Z]{16}\b',
    'ключ API': rb'\b(?:AIza[0-9A-Za-z_-]{35}|sk-(?:proj-)?[a-zA-Z0-9_-]{32,})\b',
    'секрет в настройках': (
        rb'''(?i)\b(?:dji_key_[45]|[a-z0-9_]*(?:api_key|client_secret|password|access_token|signing_key))'''
        rb'''["']?\s*[:=]\s*["']?(?!current-password\b)[a-z0-9_+./=!@#-]{16,}(?![a-z0-9_+./=!@#(-])'''
    ),
}
PATTERNS = {k: re.compile(v) for k, v in PATTERNS.items()}


def scan_file(path):
    name = path.name.lower()
    if (name in {'.env', 'keystore.properties', 'signing.properties', 'local.properties'}
            or name.endswith(('.jks', '.keystore', '.pfx', '.key', '.p12', '.jceks'))):
        return 'закрытый файл'
    if path.is_symlink():
        return 'символическая ссылка'
    # Include binary assets. The overlap is larger than every minimum match.
    with path.open('rb') as src:
        tail = b''
        for block in iter(lambda: src.read(65536), b''):
            data = tail + block
            for reason, pattern in PATTERNS.items():
                if pattern.search(data):
                    return reason
            tail = data[-512:]


def scan():
    names = git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split(b'\0')
    n = 0
    failed = []
    for raw in filter(None, names):
        path = ROOT / os.fsdecode(raw)
        result = scan_file(path)
        if result:
            failed.append(f'{path.relative_to(ROOT)} · {result}')
        n += 1
    ensure(not failed, 'Упаковка остановлена\n' + '\n'.join(failed))
    return f'Проверено файлов · {n}'


def md(value):
    return re.sub(r'([\\[\]*_`])', r'\\\1', html.escape(' '.join(value.split())))


def notes(path, revision):
    ensure(re.fullmatch('[a-f0-9]{40}', revision), 'Требуется SHA коммита')
    groups = {s: [] for s in ('Частично', 'Осталось', 'Реализовано')}
    seen = set()
    with path.open(encoding='utf-8-sig', newline='') as src:
        entries = csv.DictReader(src, delimiter=';', strict=True)
        for r in entries:
            item = int(r['ID'])
            ensure(1 <= item <= 1000 and item not in seen, f'Повтор или ошибка ID {item}')
            seen.add(item)
            state = r['Статус']
            ensure(state in groups, f'Неизвестный статус задачи {item}')
            ensure(r['Идея'].strip() and r['Ожидаемый результат'].strip(), f'Пустая задача {item}')
            # The source report is also the test register. Pin links to the release commit.
            link = f'{REPO}/blob/{revision}/docs/progress-875.csv#L{entries.line_num}'
            detail = md(r['Заметки'] or r['Ожидаемый результат'])
            groups[state].append(f'- [№{item} · проверка]({link}) {md(r["Идея"])}. {detail}')
    ensure(seen, 'Пустой отчёт')
    parts = ['# SkyShelf · изменения и ограничения',
             'Программные проверки не подтверждают работу с конкретным пультом, камерой или дроном.',
             'Перед установкой проверьте совместимость модели и условия выбранной версии.']
    for state, title in [('Частично', 'Проверены лишь отдельные сценарии'),
                         ('Осталось', 'Возможности без подтверждения'),
                         ('Реализовано', 'Принятые изменения')]:
        items = groups[state]
        parts.append(f'## {title} · {len(items)}')
        if items:
            parts.append('\n'.join(items))
    return '\n\n'.join(parts) + '\n'


def downloads(document, version):
    ensure(re.fullmatch(r'[0-9]+(?:\.[0-9]+){1,2}', version), 'Некорректная версия')
    names = [f'SkyShelf-{version}-{flavor}.apk' for flavor in ('offline', 'hub')]
    names.extend([f'SkyShelf-Server-{version}.zip', 'SHA256SUMS'])
    expected = {n: f'{REPO}/releases/download/v{version}/{n}' for n in names}
    actual = [s for s in re.findall(r'\]\(([^)\s]+)\)', document)
              if '/releases/download/' in s or s.endswith(('.apk', '.zip', '/SHA256SUMS'))]
    ensure(sorted(actual) == sorted(expected.values()), 'Состав или версия ссылок в README.md не совпадает с выпуском')
    return expected


def links(version, verified=None, opener=urllib.request.urlopen):
    urls = downloads((ROOT / 'README.md').read_text(encoding='utf-8'), version)
    with opener(urls.pop('SHA256SUMS'), timeout=30) as stream:
        sums = stream.read(8193)
    ensure(len(sums) <= 8192, 'Слишком длинный SHA256SUMS')
    if verified:
        ensure(sums == (verified / 'SHA256SUMS').read_bytes(), 'Контрольные суммы не совпадают с проверенным выпуском')
    pairs = [re.fullmatch(r'([0-9a-f]{64})  (\S+)', line) for line in sums.decode('ascii').splitlines()]
    ensure(all(pairs) and len(pairs) == len(urls), 'Неверный формат SHA256SUMS')
    checks = {p[2]: p[1] for p in pairs}
    ensure(checks.keys() == urls.keys(), 'Неверный состав SHA256SUMS')
    for name, url in urls.items():
        with opener(url, timeout=60) as stream:
            got = digest(stream, 256 * 1024 * 1024)
        ensure(got == checks[name], f'Не совпадает SHA-256 · {name}')
        if verified:
            with (verified / name).open('rb') as src:
                ensure(digest(src) == got, f'Другая версия · {name}')
    return f'Проверены 4 ссылки и хеши 3 файлов версии {version}'


def archive(path):
    with path.open('rb') as src:
        checksum = digest(src)
    entries = {}
    with ZipFile(path) as z:
        for item in z.infolist():
            ensure(item.filename not in entries, 'Повтор имени в ZIP')
            with z.open(item) as data:
                entries[item.filename] = (
                    digest(data), item.date_time, item.compress_type, item.compress_size, item.external_attr,
                    item.extra, item.comment)
    return checksum, entries


def compare(first, second):
    left, a = archive(first)
    right, b = archive(second)
    common = sorted(a.keys() & b.keys())
    return {
        'identical': left == right, 'sha256': [left, right],
        'removed': sorted(a.keys() - b.keys()), 'added': sorted(b.keys() - a.keys()),
        'content': [n for n in common if a[n][0] != b[n][0]],
        'timestamps': [n for n in common if a[n][1] != b[n][1]],
        'metadata': [n for n in common if a[n][2:] != b[n][2:]],
        'order_changed': list(a) != list(b),
    }


def rebuild(flavor):
    ensure(not git('status', '--porcelain', '--untracked-files=no'), 'Сначала зафиксируйте изменения')
    scan()
    with tempfile.TemporaryDirectory(prefix='skyshelf-repro-') as temp:
        apks = []
        for replica in ('first', 'second'):
            checkout = Path(temp) / replica
            checkout.mkdir()
            git('checkout-index', '--all', '--prefix=' + str(checkout) + '/')
            task = f':app:assemble{flavor.capitalize()}Release'
            subprocess.run(['./gradlew', '--no-daemon', '--offline', '--max-workers=2',
                            '--no-build-cache', '--rerun-tasks', task], cwd=checkout, check=True,
                           stdout=sys.stderr)
            apks.append(checkout / 'app/build/outputs/apk' / flavor / 'release' /
                        f'app-{flavor}-release-unsigned.apk')
        return compare(*apks)


# Use Gradle's selected components, not declarations or all entries in a cache.
INIT = """
gradle.projectsEvaluated {
    def app = gradle.rootProject.project(':app')
    app.tasks.register('skyResolvedModules') {
        doLast {
            def found = [:]
            app.findProperty('skyConfigurations').split(',').each { key ->
                def result = app.configurations.getByName(key).incoming.resolutionResult
                if (result.allDependencies.any { it instanceof org.gradle.api.artifacts.result.UnresolvedDependencyResult }) {
                    throw new GradleException("Unresolved dependency in " + key)
                }
                found[key] = result.allComponents.collect { component ->
                    def id = component.id
                    id instanceof org.gradle.api.artifacts.component.ModuleComponentIdentifier ?
                        [id.group, id.module, id.version] : null
                }.findAll { it != null }
            }
            println 'SKY_MODULES=' + groovy.json.JsonOutput.toJson([home:gradle.gradleUserHomeDir.path, modules:found])
        }
    }
}
"""


def resolved(configs):
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / 'sky.gradle'
        path.write_text(INIT, encoding='utf-8')
        proc = subprocess.run(['./gradlew', '--no-daemon', '--max-workers=2', '--offline', '--quiet',
                               '--init-script', str(path), '-PskyConfigurations=' + ','.join(configs),
                               ':app:skyResolvedModules'], cwd=ROOT, check=True, stdout=subprocess.PIPE,
                              text=True, encoding='utf-8')
        for line in proc.stdout.splitlines():
            if line.startswith('SKY_MODULES='):
                return json.loads(line.split('=', 1)[1])
    raise ValueError('Не удалось получить зависимости Gradle')


def license_list(cache, component):
    ensure(len(component) == 3 and all(re.fullmatch(r'[a-zA-Z0-9_][a-zA-Z0-9_.+-]*', v)
                                       for v in component), 'Неверные координаты Maven')
    poms = sorted(cache.joinpath(*component).glob('*/*.pom'))
    if len(poms) != 1 or poms[0].stat().st_size > 2**20:
        return []
    data = poms[0].read_bytes()
    if b'<!DOCTYPE' in data.upper():
        return []
    root = ET.fromstring(data)
    return [{'name': node.findtext('{*}name'), 'url': node.findtext('{*}url')}
            for node in root.findall('./{*}licenses/{*}license') if node.findtext('{*}name')]


def origins(apk,components,cache):
    # Compare exact library bytes rather than attributing duplicate names to the first AAR.
    providers={}
    for coord in components:
        for aar in cache.joinpath(*coord).glob('*/*.aar'):
            with ZipFile(aar) as z:
                for entry in z.infolist():
                    if not re.fullmatch(r'jni/[^/]+/[^/]+[.]so',entry.filename):
                        continue
                    providers.setdefault("lib/"+entry.filename[4:],[]).append((coord,aar,entry.filename))
    result={}
    for filename in apk.namelist():
        if not filename.startswith('lib/') or not filename.endswith('.so'):
            continue
        with apk.open(filename) as lib:
            checksum=digest(lib)
        result[filename]=[]
        for coord,aar,entry in providers.get(filename,[]):
            with ZipFile(aar) as z,z.open(entry) as src:
                if digest(src)==checksum:
                    result[filename].append(':'.join(coord)+' / '+aar.name+' / '+entry)
    return result


def inventory(apks):
    configs = {}
    for apk in apks:
        m = re.fullmatch(r'app-(offline|hub|msdk4|msdk5)-(debug|release)(?:-unsigned)?\.apk', apk.name)
        if m:
            configs[apk] = m[1] + m[2].capitalize() + 'RuntimeClasspath'
        else:
            m = re.fullmatch(r'SkyShelf-[0-9.]+-(offline|hub)\.apk', apk.name)
            ensure(m, f'Неизвестное имя APK · {apk.name}')
            configs[apk] = m[1] + 'ReleaseRuntimeClasspath'
    graph = resolved(sorted(set(configs.values())))
    cache = Path(graph['home']) / 'caches/modules-2/files-2.1'
    reports = []
    for apk, config in configs.items():
        modules = []
        for coord in sorted(graph['modules'][config]):
            licenses = license_list(cache, coord)
            modules.append({'module': ':'.join(coord), 'licenses': licenses,
                            'manual_review': not licenses})
        with ZipFile(apk) as z:
            libraries=origins(z,graph['modules'][config],cache)
            embedded = sorted(n for n in z.namelist() if n.endswith('.so')
                              or re.search(r'(?:^|/)(?:license|notice|copying)', n, re.I))
        with apk.open('rb') as src:
            reports.append({'apk': apk.name, 'sha256': digest(src), 'configuration': config,
                            'runtime': modules, 'embedded': embedded, 'native_origins': libraries})
    return reports


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    cmds = parser.add_subparsers(dest='command', required=True)
    cmds.add_parser('scan')
    changelog = cmds.add_parser('notes')
    changelog.add_argument('--brief', action='store_true')
    post = cmds.add_parser('links')
    post.add_argument('--version', required=True)
    post.add_argument('--verified-dir', type=Path)
    sbom = cmds.add_parser('inventory')
    sbom.add_argument('apks', nargs='+', type=Path)
    check = cmds.add_parser('compare')
    check.add_argument('files', nargs=2, type=Path)
    builds = cmds.add_parser('rebuild')
    builds.add_argument('flavor', choices=FLAVORS)
    for cmd in (sbom, check, builds, changelog):
        cmd.add_argument('--out', type=Path)
    args = parser.parse_args(argv)
    if args.command == 'scan':
        print(scan())
        return 0
    if args.command == 'links':
        print(links(args.version, args.verified_dir))
        return 0
    if args.command == 'notes':
        result = notes(PROGRESS, git('rev-parse', 'HEAD').decode().strip())
        if args.brief:
            result = result.split('## Принятые изменения')[0]
            result += '\n[Все изменения и проверки](' + REPO + '/blob/' + git('rev-parse', 'HEAD').decode().strip() + '/docs/progress-875.csv)\n'
    elif args.command == 'inventory':
        result = inventory(args.apks)
    elif args.command == 'compare':
        result = compare(*args.files)
    else:
        result = rebuild(args.flavor)
    text = result if isinstance(result, str) else json.dumps(result, ensure_ascii=False, indent=2) + '\n'
    if args.out:
        args.out.write_text(text, encoding='utf-8')
    else:
        print(text, end='')
    return int(isinstance(result, dict) and not result['identical'])


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (ValueError, OSError, BadZipFile, KeyError, ET.ParseError, csv.Error,
            subprocess.CalledProcessError) as error:
        sys.exit(str(error))
