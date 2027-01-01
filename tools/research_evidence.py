"""Public DJI documentation, third-party credits and local release evidence. No network."""
from collections import defaultdict
from hashlib import sha256
from html import escape
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import urlsplit


STUDY_DATE = "2027-01-01"
PRESS = "https://www.dji.com/newsroom/news/dji-releases-new-firmware-for-phantom-3-professional-advanced"
APK_INDEX = "https://dji-go-for-products-before-p4.apkgold.in/"
# Public index labels, never download URLs. A listing is not evidence of a particular versionCode.
ARCHIVE = {
    APK_INDEX: "61 60 59 58",
    APK_INDEX + "ajax/versions.php?apk_id=4625": "52 50 46 43 42 38 34 30 28 26 23 22 11 10 8 5",
}
PUBLIC_NAMES = ("DJI GO", "DJI GO 4", "DJI Fly")
DOCS = Path(__file__).with_name("research_sources.json")
ANDROID_LINE = re.compile(
    r"^(?:\d+\.\s+|• )?DJI (Fly|GO(?: 4)?) (?:app(?:: ios v\s*[\d.]+,)? )?"
    r"Android(?: version)?(?: (?:upgraded|updated) to)?\s*[:：]?\s*(?:v\s*){1,2}"
    r"(\d+\.\d+\.\d+(?:\.\d+)?)\.?$", re.I)


def journal_versions(text):
    """Only named Android releases. Skip requirements, Pilot and iOS-only entries."""
    rows = []
    for page, content in enumerate(text.split("\f"), 1):
        for line in content.splitlines():
            found = ANDROID_LINE.fullmatch(" ".join(line.split()))
            if found:
                name = next(n for n in PUBLIC_NAMES if n.casefold() == "dji " + found[1].casefold())
                rows.append([page, name, found[2]])
    return rows


def documents():
    return json.loads(DOCS.read_text(encoding="utf-8"))


def check_document(path):
    """Only pass a known public release document to the optional PDF reader."""
    with Path(path).open("rb") as stream:
        data = stream.read(1_600_001)
    digest = sha256(data).hexdigest()
    matches = [d for d in documents() if d["sha256"] == digest]
    if not matches or len(data) > 1_600_000:
        raise ValueError("Нет точного совпадения с проверенными PDF")
    try:
        text = subprocess.run(["pdftotext", "-layout", "-", "-"], input=data, check=True,
                              timeout=20, capture_output=True).stdout.decode("utf-8")
    except subprocess.SubprocessError as exc:
        raise ValueError("Не удалось прочитать текст PDF") from exc
    rows = journal_versions(text)
    if any(d["versions"] != rows for d in matches):
        raise ValueError("Выдержки не совпали. Проверьте версию pdftotext и страницы")
    return {"documents": [d["model"] for d in matches], "sha256": digest, "rows": len(rows)}


def link(url, label):
    if urlsplit(url).scheme != "https":
        raise ValueError("Ссылки источников должны использовать HTTPS")
    return f'<a rel="noreferrer" href="{escape(url)}">{escape(label)}</a>'


def public_index(samples):
    """Group by app and full version, and preserve all version codes within each group."""
    groups = defaultdict(lambda: dict(codes=set(), dji=[], external=[]))
    for row in samples:
        groups[row["app"], row["version"]]["codes"].add(row["code"])
    for doc in documents():
        for page, app, version in doc["versions"]:
            citation = (doc["url"] + f"#page={page}", f'{doc["model"]} · с. {page}')
            refs = groups[app, version]["dji"]
            if citation not in refs:
                refs.append(citation)
    groups["DJI GO", "2.4.1"]["dji"].append((PRESS, "Сообщение DJI от 25.11.2015"))
    for source, versions in ARCHIVE.items():
        for last in versions.split():
            groups["DJI GO", "3.1." + last]["external"].append((source, "APKGold"))
    return groups


def coverage(samples, bar):
    groups = public_index(samples)
    n_known = sum(bool(g["dji"]) for g in groups.values())
    n_hits = sum(bool(g["dji"] and g["codes"]) for g in groups.values())
    n_codes = sum(len(g["codes"]) for g in groups.values())
    docs = documents()
    out = ["<h2>Какие публикации охвачены</h2>",
           f"<p>Сверка на {STUDY_DATE}. Из {len(docs)} PDF взято {sum(len(d['versions']) for d in docs)} "
           f"строк Android. Вместе с объявлением DJI это {n_known} разных пар «приложение и версия». "
           f"В выборке {n_codes} кодов сборки. У DJI есть публикация для {n_hits} версий выборки.</p>",
           "<p>Полоса показывает долю версий по указанным источникам. Два разных кода одной версии "
           "занимают одно деление. Документы DJI не подтверждают конкретный код сборки. "
           "Каталог APKGold показан отдельно. Полная история магазина неизвестна.</p>"]
    for app in PUBLIC_NAMES:
        rows = [(v, g) for (a, v), g in groups.items() if a == app]
        rows.sort(key=lambda row: tuple(map(int, row[0].split("."))))
        for key, caption in (("dji", "сведения DJI"), ("external", "APKGold"), (None, "все источники и выборка")):
            subset = [g for _, g in rows if key is None or g[key]]
            out.append(bar(f"{app} · {caption}", sum(bool(g["codes"]) for g in subset), len(subset)))
        out.append(f"<details><summary>{escape(app)} · версии и пробелы</summary><table>"
                   "<tr><th>Версия</th><th>Коды в выборке</th><th>Свидетельства</th></tr>")
        for version, group in rows:
            codes = ", ".join(sorted(group["codes"])) or "Пробел"
            sources = " · ".join(link(*ref) for ref in group["dji"] + group["external"])
            out.append(f"<tr><td>{escape(version)}</td><td>{escape(codes)}</td>"
                       f"<td>{sources or 'Только выборка'}</td></tr>")
        out.append("</table></details>")
    return "".join(out)


# README notices take precedence over the GitHub archived flag and commit age.
GITHUB = "https://github.com/dji-sdk/"
V5 = GITHUB + "Mobile-SDK-Android-V5"
MOBILE_DOCS = "https://developer.dji.com/mobile-sdk/documentation/introduction/index.html"
CLOUD_DOCS = "https://developer.dji.com/doc/cloud-api-tutorial/en/"
CLOUD_END = "DJI прекратила обновления и поддержку 10.04.2025. Указаны документация и новое поколение API."
REPOS = {
    "DJI-Cloud-API-Demo": ("2025-04-10", CLOUD_END, [CLOUD_DOCS, GITHUB + "Cloud-API-2"]),
    "Cloud-API-Demo-Web": ("2025-04-10", CLOUD_END, [CLOUD_DOCS, GITHUB + "Cloud-API-2"]),
    "Mobile-SDK-Tutorial": ("2019-01-08", "DJI пометила примеры Deprecated и направляет к документации.",
                            [MOBILE_DOCS]),
    "Mobile-SDK-Android": ("2024-10-24", "В README указана ветка V5 для поддерживаемых устройств.", [V5]),
    "Mobile-SDK-Android-V5": ("2026-12-02", "", ["https://developer.dji.com/doc/mobile-sdk-tutorial/en/"]),
    "RoboMaster-SDK": ("2024-05-10", "", []),
    "Onboard-SDK": ("2024-02-28", "", []),
}


def repository_flags(snapshot):
    if not isinstance(snapshot, list):
        raise ValueError("Нужна выгрузка списка репозиториев GitHub")
    states = {}
    for entry in snapshot:
        if not isinstance(entry, dict):
            raise ValueError("Ошибка в списке репозиториев")
        name = entry.get("name")
        if not isinstance(name, str) or name not in REPOS:
            continue
        if (name in states or entry.get("full_name") != "dji-sdk/" + name
                or type(entry.get("archived")) is not bool
                or not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", str(entry.get("pushed_at")))):
            raise ValueError("Проверьте владельца, дату отправки и статус архива GitHub")
        states[name] = entry["archived"], entry["pushed_at"][:10]
    return states


def repositories(snapshot=None):
    current = repository_flags(snapshot) if snapshot is not None else {}
    out = [f"<h2>Поддержка примеров DJI</h2><p>Проверено {STUDY_DATE} по "
           + link("https://api.github.com/orgs/dji-sdk/repos?per_page=100", "GitHub API")
           + " и README. На эту дату у всех перечисленных проектов archived=false. "
           "Последняя отправка кода сама по себе не подтверждает поддержку. "
           "Проверяйте совместимость при переходе на другую ветку.</p>",
           "<table><tr><th>Пример и README</th><th>Отправка при сверке</th><th>Статус GitHub</th>"
           "<th>Сообщение владельца</th><th>Официальный ресурс</th></tr>"]
    for name, (pushed, status, refs) in REPOS.items():
        links = "<br>".join(link(url, "Документация" if "developer.dji.com" in url else url.split("/")[-1])
                            for url in refs)
        flag = "Не архивирован" if snapshot is None else "Нет в приложенной выгрузке"
        if name in current:
            archived, last = current[name]
            flag = "Архив · только чтение" if archived else "Не архивирован"
            if last != pushed:
                flag += f" · дата в выгрузке {last}. Перепроверьте README"
        out.append(f"<tr><td>{link(GITHUB + name + '#readme', name)}</td><td>{pushed}</td><td>{flag}</td>"
                   f"<td>{escape(status or 'Заявление о прекращении поддержки не найдено')}</td>"
                   f"<td>{links or 'Замена не указана'}</td></tr>")
    return "".join(out) + "</table>"


GRADIENT = "java/com/amap/api/maps/model/Gradient.java"
ANIMATION = "java/com/autonavi/amap/mapcore/animation/GLAnimation.java"
TIMELINE = "layout/view_editor_timeline.xml"
TERMS = "https://lbs.amap.com/pages/terms/"
AMAP = "https://a.amap.com/lbs/static/unzip/Android_Map_Doc/3D/com/amap/api/maps/model/Gradient.html"
APACHE = "https://www.apache.org/licenses/LICENSE-2.0"
AOSP = "https://android.googlesource.com/platform/frameworks/support/+/"
CREDITS = {
    "AMap · Gradient": (GRADIENT, "高德 · AMap. Права поставщика и третьих лиц, раздел 7.",
                         [(AMAP, "Класс Gradient"), (TERMS, "Условия AMap")]),
    "AMap · GLAnimation": (ANIMATION, "Пространство имён AutoNavi/AMap. Отдельная лицензия класса неизвестна.",
                            [(TERMS, "Условия AMap, раздел 7")]),
    "Support v7 · RecyclerView": (TIMELINE, "© 2013 The Android Open Source Project. Apache 2.0.",
        [(AOSP + "android-7.0.0_r1/v7/recyclerview/src/android/support/v7/widget/RecyclerView.java", "Уведомление"),
         (APACHE, "Лицензия")]),
    "AndroidX · RecyclerView": (TIMELINE, "© 2018 The Android Open Source Project. Apache 2.0.",
        [(AOSP + "androidx-main/recyclerview/recyclerview/src/main/java/androidx/recyclerview/widget/RecyclerView.java",
          "Уведомление"), (APACHE, "Лицензия")]),
}
# Presence markers from apk_study/files.json, in the order of apk_study/coverage.json.
SIGNALS = {GRADIENT: "AAABBBBBBBCCCDEFGHI", ANIMATION: "000000ABCDEEEFGGHIJ", TIMELINE: "AAABBBBBBBBBBBBBCC0"}


def check_study(path, samples):
    """Check only existing metadata, never open an APK or a binary module."""
    path = Path(path)
    def load(filename):
        return json.loads((path / filename).read_text(encoding="utf-8"))
    def identity(rows):
        return [(row["app"], row["version"], row["code"], row["sha256"]) for row in rows]
    if (identity(load("android_catalog.json")) != identity(samples)
            or identity(load("apk_study/coverage.json")) != identity(samples)):
        raise ValueError("Состав или порядок сборок исследования изменился")
    files = load("apk_study/files.json")
    for name, signals in SIGNALS.items():
        if files.get(name) != signals:
            raise ValueError(f"Нужна повторная проверка присутствия {name}")
    return {"builds": len(samples), "markers": {name: len(s) - s.count("0") for name, s in SIGNALS.items()}}


def credits(samples):
    identities = [[s["app"], s["version"], s["code"], s["sha256"]] for s in samples]
    fingerprints = sha256(json.dumps(identities, separators=(",", ":")).encode()).hexdigest()
    if fingerprints != "0d5af82c7737a7179fe6b87ba90457f72ab9d1b198ca8f5ea5af0a477e3040c6":
        raise ValueError("Таблица уведомлений относится к другой выборке APK")
    out = ["<h2>Указатель уведомлений сторонних компонентов</h2>"
           "<p>Наблюдения по индексам files.json и coverage.json и описанию двух разметок GO. "
           "Лицензии указаны для опубликованных исходников. Версии зависимостей и условия "
           "конкретных поставок DJI не подтверждены. Указатель охватывает выбранные компоненты.</p>"]
    for name, (marker, message, links) in CREDITS.items():
        present = [s for s, symbol in zip(samples, SIGNALS[marker]) if symbol != "0"]
        if marker == TIMELINE:
            # Only these two layout contents were checked in the study.
            code = "32018968" if name.startswith("Support") else "36020963"
            present = [s for s in present if s["app"] == "DJI GO" and s["code"] == code]
        out.append(f"<details><summary>{escape(name)} · подтверждений {len(present)}</summary>"
                   f"<p>{escape(message)} {' · '.join(link(*ref) for ref in links)}</p>"
                   f"<code>{escape(marker)}</code><ul>")
        out.extend(f"<li>{escape(s['app'])} {escape(s['version'])} · {escape(s['code'])}</li>" for s in present)
        out.append("</ul></details>")
    return "".join(out)


WIKI = "https://github.com/o-gs/dji-firmware-tools/wiki/DJI-Firmwares"
# Exact English role descriptions of mNNNN in the P3S_FW/P3X_FW table, Russian SkyShelf names.
# The English descriptions aren't always unique and are never used to merge channels.
ROLES = {
    "0100": ("Video processing app", "Обработка фото и видео"),
    "0101": ("Video processing loader", "Загрузчик камеры"),
    "0305": ("Flight controller loader", "Загрузчик контроллера"),
    "0306": ("Flight controller app", "Программа контроллера"),
    "0400": ("Gimbal master control", "Подвес"),
    "0800": ("FPV feed in P3X", "Видео FPV · Professional"),
    "0900": ("Lightbridge transmission control", "Lightbridge"),
    "1100": ("Battery model 1 FW", "Батарея · ревизия 1"),
    "1101": ("Battery model 2 FW", "Батарея · ревизия 2"),
    **{f"120{i}": ("ESC firmware", f"Регулятор ESC · {i}") for i in range(4)},
    "1300": ("RC video transcoding", "Пульт · видео"),
    "1400": ("RC MCU for GL300a/b", "Контроллер GL300"),
    "1500": ("OFDM USB controller", "USB на плате OFDM"),
    "1600": ("RC USB controller", "Пульт · USB 1"),
    "1601": ("RC USB controller", "Пульт · USB 2"),
    "1700": ("VPS camera", "Нижняя камера"),
    "1701": ("VPS sonar", "Дальномер"),
    "1900": ("OFDM FPGA bitstream", "Конфигурация FPGA"),
    **{f"200{i}": ("RC FPGA bitstream", f"Пульт · FPGA {i+1}") for i in range(3)},
}


def module_id(label):
    value = " ".join(label.split()).casefold() if isinstance(label, str) else ""
    matches = [mid for mid, roles in ROLES.items()
               if value in (mid, "m"+mid, roles[0].casefold(), roles[1].casefold())]
    if len(matches) != 1:
        raise ValueError(f"Нужно точное обозначение узла Phantom 3. Варианты {', '.join(matches) or 'не найдены'}")
    return matches[0]


def module_rows(db, source):
    """Accept a built-in catalog key or the metadata-only export from the SkyShelf research desk."""
    if isinstance(source, str):
        if source not in db["packages"]:
            raise ValueError("Пакет отсутствует в каталоге")
        blocks = [dict(id=mid, **db["parts"][i]) for mid, i in db["packages"][source]["rows"]]
    elif isinstance(source, dict):
        blocks = source.get("blocks")
    else:
        raise ValueError("Нужно имя пакета или JSON с blocks")
    if not isinstance(blocks, list) or not 0 < len(blocks) <= len(ROLES):
        raise ValueError("Пустой или неподдерживаемый список блоков")
    result = {}
    for row in blocks:
        if not isinstance(row, dict):
            raise ValueError("Нужен объект с обозначением блока")
        mid = module_id(row.get("id"))
        version, digest, size = row.get("version"), row.get("sha256"), row.get("size", row.get("bytes"))
        if mid in result:
            raise ValueError("Повторное обозначение одного блока")
        if not isinstance(version, str) or not re.fullmatch(r"\d{1,6}(?:\.\d{1,6}){0,5}", version):
            raise ValueError("Проверьте номер версии")
        if type(size) is not int or size <= 0 or (digest is not None and (
                not isinstance(digest, str) or not re.fullmatch("[0-9A-Fa-f]{64}", digest))):
            raise ValueError("Проверьте размер и SHA-256 блока")
        result[mid] = dict(label=row["id"], version=version, size=size, sha256=digest.lower() if digest else None)
    return result


def compare_modules(db, left, right):
    a, b = module_rows(db, left), module_rows(db, right)
    output = []
    for mid in sorted(a.keys() | b.keys()):
        x, y = a.get(mid), b.get(mid)
        if x is None or y is None:
            status = "Только справа" if x is None else "Только слева"
        elif x["sha256"] and y["sha256"]:
            if x["sha256"] != y["sha256"]:
                status = "Содержимое отличается"
            elif x["size"] != y["size"]:
                raise ValueError("Противоречие размеров при совпадении SHA-256")
            else:
                status = "Совпадает SHA-256"
        elif x["size"] != y["size"]:
            status = "Разный размер"
        else:
            status = "Содержимое не проверено"
        output.append(dict(id=mid, wiki="m"+mid, role=ROLES[mid][1], left=x, right=y, status=status))
    return output


def crosswalk():
    return ("<h2>Обозначения узлов Phantom 3</h2><p>Сверка в пределах P3S_FW и P3X_FW по "
            + link(WIKI, "справочнику сообщества o-gs")
            + ". Одно общее назначение может относиться к разным ID. Сохраняйте номер канала.</p>"
            "<table><tr><th>ID</th><th>Справочник</th><th>Описание</th><th>SkyShelf</th></tr>"
            + "".join(f"<tr><td>{mid}</td><td>m{mid}</td><td>{eng}</td><td>{ru}</td></tr>"
                      for mid, (eng, ru) in sorted(ROLES.items())) + "</table>")
