"""Summaries from GitHub step metadata and local Android resource declarations."""
import argparse
from collections import Counter, defaultdict
from datetime import datetime
import json
import os
from pathlib import Path
import re
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZipFile


ROOT = Path(__file__).resolve().parents[1]
ANSI = re.compile(r"\x1b\[[0-9;]*m")
WARNING = re.compile(r"\bwarn(?:ing)?:", re.I)
REMOVED = re.compile(
    r"\bremoving resource (?P<pkg>[\w.]+):(?P<name>[a-zA-Z]+/[\w.]{1,180})"
    r" without required default value\b"
)
SOURCE = re.compile(r"(?:^|[/ ])(app/src/[\w./-]+\.(?:java|kt|xml)):(\d+)(?::\d+)?:?\s*warning:", re.I)
SYMBOL = re.compile(r"int(?:\[\])?\s+(\w+)\s+([\w.]+)\b")
FILE = re.compile(r"res/([a-z]+)(?:-[^/]+)?/([\w.]+)")
MAX_METADATA = 16 * 1024 * 1024


def xml_symbols(path, read):
    """Read top-level Android declarations, never string contents or references."""
    match = FILE.fullmatch(path)
    if not match:
        return
    folder, name = match.groups()
    if folder != "values":
        yield folder + "/" + name.split(".")[0]
        return
    if not name.endswith(".xml"):
        return
    data = read()
    if len(data) > MAX_METADATA or b"<!DOCTYPE" in data:
        raise ValueError("Unsupported resource metadata")
    root = ET.fromstring(data)
    for child in root:
        name = child.get("name")
        kind = child.get("type") if child.tag == "item" else child.tag
        if not name or not kind or kind in ("public", "eat-comment", "skip"):
            continue
        if kind in ("string-array", "integer-array"):
            kind = "array"
        yield f"{kind}/{name}"


def aar_symbols(aar):
    """Only inspect metadata in the AAR, without unpacking SDK binaries."""
    with ZipFile(aar) as archive:
        for item in archive.infolist():
            def read(member=item):
                if member.file_size > MAX_METADATA:
                    raise ValueError("Oversized metadata")
                return archive.read(member)
            if item.filename == "R.txt":
                for line in read().decode("utf-8-sig").splitlines():
                    match = SYMBOL.match(line)
                    if match:
                        yield "/".join(match.groups())
            elif item.filename.startswith("res/"):
                yield from xml_symbols(item.filename, read)


def resource_owners(project, gradle_home, wanted):
    """Index only resource names present in the warnings, including collisions."""
    sources = defaultdict(set)
    unreadable = 0
    app = project / "app"
    for path in sorted((app / "src").glob("*/res/*/*")):
        if not path.is_file():
            continue
        try:
            for symbol in xml_symbols('/'.join(path.parts[-3:]), path.read_bytes):
                if symbol in wanted:
                    sources[symbol].add('SkyShelf')
        except (OSError, ET.ParseError, ValueError):
            unreadable += 1
    # Static literal resValue declarations are generated before packaging.
    build = app / "build.gradle"
    gradle = build.read_text(encoding='utf-8') if build.exists() else ''
    for kind, name in re.findall(r'(?m)^\s*resValue\s+"(\w+)",\s*"([\w.]+)"', gradle):
        if f'{kind}/{name}' in wanted:
            sources[f'{kind}/{name}'].add('SkyShelf')
    pins = dict(re.findall(r"com\.dji:([\w.-]+):([\w.-]+)", gradle))
    cache = gradle_home / "caches/modules-2/files-2.1"
    scanned = 0
    for aar in sorted(cache.glob("*/*/*/*/*.aar")):
        group, module, version = aar.relative_to(cache).parts[:3]
        # Maven group, not the package in aapt's merged resource name, identifies DJI.
        vendor = group == "com.dji"
        if vendor and module in pins and pins[module] != version:
            continue
        try:
            for name in aar_symbols(aar):
                if name in wanted:
                    sources[name].add("DJI" if vendor else "other")
            scanned += 1
        except (OSError, BadZipFile, ET.ParseError, ValueError, RuntimeError):
            unreadable += 1
    return sources, scanned, unreadable


def warning_report(log, project, gradle_home):
    # Never forward arbitrary log lines or values to a public job summary.
    resources, code = Counter(), Counter()
    other = 0
    with log.open(encoding='utf-8', errors='replace') as lines:
        for line in lines:
            line = ANSI.sub('', line.replace('\\', '/'))
            if not WARNING.search(line):
                continue
            match = REMOVED.search(line)
            source = SOURCE.search(line)
            if match:
                resources[match['name']] += 1
            elif source and '..' not in source[1] and (project / source[1]).is_file():
                code[f'{source[1]}:{source[2]}'] += 1
            else:
                other += 1
    sources, scanned, unreadable = resource_owners(project, gradle_home, resources) if resources else ({}, 0, 0)
    groups = {'Код SkyShelf': code, 'Ресурсы SkyShelf': {}, 'Ресурсы DJI': {}, 'Источник не определён': {}}
    for name, count in resources.items():
        owners = sources.get(name, set())
        section = 'Источник не определён'
        if owners == {'SkyShelf'}:
            section = 'Ресурсы SkyShelf'
        elif owners == {'DJI'}:
            section = 'Ресурсы DJI'
        groups[section][name] = count
    print('### Предупреждения сборки\n')
    print('| Группа | Уникальных | Сообщений |\n| --- | ---: | ---: |')
    for label, items in groups.items():
        print(f'| {label} | {len(items)} | {sum(items.values())} |')
    print(f'| Прочие предупреждения | — | {other} |')
    if resources:
        print(f'\nПроверено AAR · {scanned}. Не удалось прочитать источников · {unreadable}.')
        print('В неопределённую группу попадают совпадения разных источников, сторонние ресурсы и имена без подтверждения.')
    for label, items in groups.items():
        if not items:
            continue
        print(f'\n#### {label}\n')
        if label == 'Ресурсы DJI':
            print('<details><summary>Показать имена ресурсов DJI</summary>\n')
        for name in sorted(items)[:250]:
            print(f'- `{name}` × {items[name]}')
        if len(items) > 250:
            print(f'- Ещё {len(items)-250} позиций в журнале сборки')
        if label == 'Ресурсы DJI':
            print('\n</details>')
    return groups


def stamp(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


def label(value):
    return str(value).replace('|', '/').replace('<', '&lt;').replace('>', '&gt;').replace('\n', ' ')[:180]


def report(runs):
    outcomes = defaultdict(lambda: defaultdict(set))
    steps = []
    for attempt, run in enumerate(runs):
        for job in run['jobs']:
            for step in job.get('steps') or []:
                start, end = step.get('started_at'), step.get('completed_at')
                if not attempt and start and end:
                    seconds = int((stamp(end)-stamp(start)).total_seconds())
                    if seconds >= 0:
                        steps.append((seconds, job['name'], step['name']))
                if step.get('conclusion') in ('failure', 'success') and job.get('head_sha'):
                    key = job['head_sha'], job['name'], step['name']
                    outcomes[key][step['conclusion']].add(attempt)
    print('### Длительность шагов проверки\n\n| Секунды | Задание | Шаг |\n| ---: | --- | --- |')
    for seconds, name, step in sorted(steps, reverse=True):
        print(f'| {seconds} | {label(name)} | {label(step)} |')
    print('\n### Разные результаты на одном коммите\n')
    mixed = [key for key, result in outcomes.items() if len(result) > 1 and
             len(result['success'] | result['failure']) > 1]
    for sha, name, step in mixed:
        print(f'- {label(sha[:10])} · {label(name)} · {label(step)}')
    if not mixed:
        print('В доступной истории расхождений не найдено. Для сравнения нужны повторные прогоны.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('runs', type=Path, nargs='*')
    parser.add_argument('--warnings', type=Path)
    parser.add_argument('--gradle-home', type=Path, default=Path(os.environ.get('GRADLE_USER_HOME') or Path.home()/'.gradle'))
    args = parser.parse_args()
    if not args.runs and not args.warnings:
        parser.error('Укажите JSON с заданиями или --warnings с журналом сборки')
    if args.warnings:
        warning_report(args.warnings, ROOT, args.gradle_home)
    if args.runs:
        report([json.loads(p.read_text(encoding='utf-8')) for p in args.runs])
