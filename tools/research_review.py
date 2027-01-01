"""Offline SkyShelf note review and local release evidence report."""
import argparse
from collections import Counter, defaultdict
from datetime import date
from hashlib import sha256
from html import escape
import json
from pathlib import Path
import re
import subprocess
import unicodedata

if __package__:
    from . import research_evidence as evidence
else:
    import research_evidence as evidence

ASSETS = Path(__file__).resolve().parents[1] / "app/src/main/assets"
FIELDS = "rights claim citation edition reference challenge decision review accessed checked sourceKind judgment parentID id".split()
REVIEW = "SkyShelf-Review-1"


def read(path):
    with Path(path).open(encoding="utf-8-sig") as stream:
        return json.load(stream)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def cards(data):
    require(isinstance(data, dict) and data.get("format") == "SkyShelf-Research-1"
            and isinstance(data.get("notes"), list) and len(data["notes"]) <= 60, "Нужен экспорт SkyShelf v1")
    result = {}
    for raw in data["notes"]:
        require(isinstance(raw, dict), "Нет карточки")
        item = {"rights": "Нет изображений", **raw}
        require(set(item) == set(FIELDS) and all(isinstance(v, str) and len(v) <= 2000 for v in item.values())
                and item["claim"].strip() and item["id"].strip() and item["id"] not in result,
                "Повтор ID или неполная карточка")
        for key in ("accessed", "checked"):
            date.fromisoformat(item[key])
        result[item["id"]] = item
    for key in result:
        digest(result, key)
    return result


def digest(notes, key):
    chain = []
    seen = set()
    require(key in notes and key, "Неизвестная карточка")
    while key:
        require(key in notes and key not in seen, "Обрыв или цикл в ссылках на источники")
        seen.add(key)
        chain.append(notes[key])
        key = notes[key]["parentID"]
    return sha256(json.dumps(chain, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def identity(value):
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def verify(notes, review, author):
    required = {"format", "date", "sha256", "id", "author", "reviewer", "field", "quote", "comment", "argument"}
    require(isinstance(review, dict) and set(review) == required and review["format"] == REVIEW
            and all(isinstance(v, str) and v.strip() and len(v) <= 2000 for v in review.values()),
            "Нужны автор, рецензент, точная цитата, замечание и аргумент")
    date.fromisoformat(review["date"])
    require(identity(review["author"]) == identity(author) != identity(review["reviewer"]),
            "Проверьте автора и независимость рецензента")
    require(digest(notes, review["id"]) == review["sha256"], "Карточка или её источник изменились")
    field = review["field"]
    require(field in FIELDS and field not in ("id", "parentID") and
            review["quote"] in notes[review["id"]][field], "Цитата не найдена в указанном поле")


def table(rows):
    return "<table>" + "".join("<tr>" + "".join("<td>" + escape(str(v)) + "</td>" for v in row)
                               + "</tr>" for row in rows) + "</table>"


def bar(title, hits, total):
    return f"<p>{escape(title)} · {hits} из {total} <meter value='{hits}' max='{total}'></meter></p>" if total else ""


TYPES = {"feature": "Новое", "fix": "Исправления", "issue": "Известные проблемы",
         "condition": "Условия", "change": "Прочие изменения", "disputed": "Спорные"}

# Exact reviewed clauses. Unknown or revised text is never classified by keywords.
# Split only at manually selected boundaries, preserving decimal commas and lists.
SPLITS = {
    "Повышена устойчивость в полёте, уточнены параметры подвеса, исправлен предпросмотр видео 2,7K, "
    "усилена защита передачи данных.": (
        "Повышена устойчивость в полёте", "уточнены параметры подвеса",
        "исправлен предпросмотр видео 2,7K", "усилена защита передачи данных"),
    "Добавлена запись видео 2,7K, при выпуске она была доступна только через DJI GO для Android.": (
        "Добавлена запись видео 2,7K", "при выпуске она была доступна только через DJI GO для Android"),
    "Повышена надёжность батареи на холоде и улучшено управление питанием.": (
        "Повышена надёжность батареи на холоде", "улучшено управление питанием"),
}

REVIEWED = {
    "feature": (
        "Добавлена запись видео 2,7K",
        "Добавлена коррекция геометрических искажений фотографий и видеозаписей с разрешением ниже 4K.",
        "Добавлена совместимость с DJI Pilot для iOS.",
        "Добавлены HD-конвертация видео, синхронизация сжатых фотографий и возврат к более ранней версии.",
        "Добавлены Point of Interest, Follow Me и Waypoint.",
        "Стала доступна запись 2,7K.",
    ),
    "fix": (
        "Исправлен периодический сбой самопроверки ESC.",
        "Исправлен самопроизвольный перезапуск батареи на холоде.",
        "Исправлен сбой обновления при выключенном пульте.",
        "Исправлено исчезновение предпросмотра при записи.",
        "Исправлено редкое повреждение изображения.",
        "Исправлено сохранение серийных снимков.",
        "Исправлены сбои определения высоты на части аппаратов, отображения калибровки компаса и истории ошибок батареи.",
        "Устранены посторонние полосы внизу снимков и видео с соотношением сторон 4∶3.",
        "исправлен предпросмотр видео 2,7K",
        "Various bug fixes.",
    ),
    "condition": (
        "Без подключения к приложению или входа в аккаунт полёт ограничен высотой 30 м и дальностью 50 м.",
        "Во время съёмки нельзя сменить формат фото.",
        "Для связи требуется обновить аппарат и пульт.",
        "при выпуске она была доступна только через DJI GO для Android",
    ),
    "change": (
        "Время остановки моторов в полёте увеличено до трёх секунд.",
        "Из видеотитров убрали высоту по данным системы визуального позиционирования.",
        "Обновлена база зон ограничения полётов.",
        "Обновлено управление запретными зонами.",
        "Обновлены зоны ограничения полётов.",
        "Повышена точность компаса.",
        "Повышена устойчивость в полёте",
        "уточнены параметры подвеса",
        "усилена защита передачи данных",
        "Повышена надёжность батареи на холоде",
        "улучшено управление питанием",
        "Снижен риск перегрева при блокировке мотора.",
        "Улучшен режим Waypoint.",
        "Улучшена навигация по точкам маршрута (Waypoint).",
        "Улучшена обработка HDR+RAW.",
    ),
}
LABELS = {part: kind for kind, parts in REVIEWED.items() for part in parts}
COMMENTS = {
    "При ошибке видеовыхода появляется логотип DJI.":
        "Описано поведение при ошибке. Неясно, новая ли это индикация или нерешённая проблема.",
    "Various bug fixes.": "Один общий пункт. Причины и число устранённых дефектов не указаны.",
    "Во время съёмки нельзя сменить формат фото.": "Ограничение режима. Статус дефекта не подтверждён.",
}


def release_changes(firmware, decisions=()):
    """One row per release. Apply explicit annotations only to an exact release and excerpt."""
    require(isinstance(decisions, (tuple, list)), "Ожидается список решений")
    pending = {}
    for choice in decisions:
        fields = {"name", "version", "bin", "text", "kind", "source", "reason"}
        require(isinstance(choice, dict) and set(choice) == fields and
                all(isinstance(v, str) and v.strip() for v in choice.values()) and choice["kind"] in TYPES,
                "Для решения укажите выпуск, цитату, тип, источник и обоснование")
        key = tuple(choice[k] for k in ("name", "version", "bin", "text"))
        require(key not in pending, "Два решения для одного пункта")
        pending[key] = choice
    releases = []
    for row in firmware:
        release = {k: row[k] for k in ("name", "version", "date", "bin")}
        lines = [(s, "firmware.json") for s in re.split(r"(?<=\.)\s+", row["note"].strip()) if s]
        if (row["name"], row["version"]) in {
                ("Phantom 3 Advanced", "1.2.7"), ("Phantom 3 Professional", "1.2.6")}:
            lines.append(("Various bug fixes.", "research.js · notes()"))
        items = []
        for sentence, origin in lines:
            for text in SPLITS.get(sentence, (sentence,)):
                kind = LABELS.get(text, "disputed")
                entry = dict(text=text, sentence=sentence, origin=origin, kind=kind,
                             comment=COMMENTS.get(text, "Нужен разбор вручную" if kind == "disputed" else ""))
                items.append(entry)
        for item in items:
            choice = pending.pop((row["name"], row["version"], row["bin"], item["text"]), None)
            if choice:
                require(sum(x["text"] == item["text"] for x in items) == 1, "Неоднозначная цитата")
                item.update(previous=item["kind"], kind=choice["kind"], source=choice["source"], reason=choice["reason"])
        counts = Counter(item["kind"] for item in items)
        release.update(items=items, counts={key: counts[key] for key in TYPES} if items else None)
        releases.append(release)
    require(not pending, "Решение не соответствует выпуску или выдержке")
    return releases


def changes_html(releases):
    rows = [("Модель", "Версия", *TYPES.values(), "Всего")]
    details = []
    totals = Counter()
    for row in releases:
        values = row["counts"]
        if values:
            totals.update(values)
        cells = [values[k] for k in TYPES] + [len(row["items"])] if values else ["—"] * (len(TYPES) + 1)
        rows.append((row["name"], row["version"], *cells))
        items = [("Тип", "Выдержка", "Источник", "Пояснение")]
        for item in row["items"]:
            note = item["comment"]
            if "previous" in item:
                note += f" Ручная оценка · ранее «{TYPES[item['previous']]}» · {item['reason']} · {item['source']}"
            items.append((TYPES[item["kind"]], item["text"], item["origin"], note))
        title = escape(row["name"] + " · " + row["version"] + " · " + row["date"])
        details.append("<details><summary>" + title + "</summary>" +
                       (table(items) if values else "<p>Нет выдержек</p>") + "</details>")
    if totals:
        rows.append(("Все сводки", "", *(totals[k] for k in TYPES), sum(totals.values())))
    return ("<h2>Изменения по выпускам</h2><p>Учтены только локальные выдержки. Перечень при одном глаголе "
            "считается одним пунктом. Независимые утверждения разделены вручную. Ноль означает отсутствие "
            "явных упоминаний в сводке. Прочерк означает отсутствие текста. Спорные пункты учтены отдельно.</p>" +
            table(rows) + "<h3>Разбор по пунктам</h3>" + "".join(details))


def report(catalog=(), decisions=(), repositories=None):
    data = read(ASSETS / "research-data.json")
    firmware = read(ASSETS / "firmware.json")
    samples = data["apps"]
    builds = defaultdict(set)
    for row in samples:
        builds[row["app"], row["version"]].add(row["code"])
    out = ["<!doctype html><html lang=ru><meta charset=utf-8><meta name=viewport content='width=device-width'>"
           "<title>SkyShelf · Охват APK</title><style>body{max-width:70rem;margin:auto;padding:1rem;"
           "font:16px system-ui;color:#162c42}table{border-collapse:collapse;width:100%}td{padding:.45rem;"
           "border:1px solid #bcd;overflow-wrap:anywhere}tr:first-child{background:#dceffa;font-weight:bold}"
           "meter{width:40%}th{text-align:left;padding:.4rem}details{margin:.9rem 0}"
           "summary{cursor:pointer;color:#004d74}code{overflow-wrap:anywhere}"
           "@media(max-width:700px){table{display:block;overflow-x:auto}}</style><h1>Охват выборки APK</h1>",
           f"<p>В research-data.json изучено {len(samples)} APK. Полный перечень выпусков неизвестен.</p>"]
    for app in sorted(set(x["app"] for x in samples)):
        out.append(bar(app + " · доля выборки", sum(x["app"] == app for x in samples), len(samples)))
    out.extend([evidence.coverage(samples, bar), evidence.repositories(repositories), evidence.credits(samples)])
    extra = {}
    for row in catalog:
        require(isinstance(row, dict) and all(isinstance(row.get(k), str) and row[k].strip()
                for k in ("app", "version", "source")) and isinstance(row.get("code", ""), str),
                "Нужны app, version, source и необязательная строка code")
        key = row["app"], row["version"], row.get("code", "")
        extra.setdefault(key, []).append(row["source"])
    if extra:
        rows = []
        hits = 0
        for (app, ver, code), sources in extra.items():
            match = code in builds.get((app, ver), ()) if code else (app, ver) in builds
            hits += match
            rows.append((app, ver, code or "—", ("Есть сборка" if code else "Есть версия") if match
                         else "Нет в выборке", ", ".join(sources)))
        out += ["<h2>Дополнительные сведения пользователя</h2>", bar("Охват указанных позиций", hits, len(extra)),
                table([("Приложение", "Версия", "Код", "Результат", "Источник")] + rows)]
    out += ["<h2>Сборки APK</h2><p>Разные коды одной версии отмечены отдельно. Дат выпуска APK нет.</p>",
            table([("Приложение", "Версия", "Код", "Сравнение", "Источник", "SHA-256")] +
                  [(x["app"], x["version"], x["code"], "Разные сборки" if len(builds[x["app"], x["version"]]) > 1
                   else "Один код", x["source"], x["sha256"]) for x in samples])]
    times = {v["sha"]: v["build"] for v in data["packages"].values()}
    ids = defaultdict(set)
    for row in firmware:
        ids[row["name"], row["version"]].add(row["bin"])
    out += ["<h2>Прошивки</h2><p>Сравнение содержимого BIN внутри одной модели и версии. "
            "Разница дат сама по себе не доказывает смену сборки.</p>",
            table([("Модель", "Версия", "Выпуск", "Сборка", "BIN SHA-256", "Отличия")] +
                  [(r["name"], r["version"], r["date"], times.get(r["bin"]) or "—", r["bin"],
                    "Разные BIN" if len(ids[r["name"], r["version"]]) > 1 else "Один BIN") for r in firmware])]
    out.append(changes_html(release_changes(firmware, decisions)))
    out.append(evidence.crosswalk())
    return "\n".join(out) + "</html>"


def precision_report(inputs):
    """Reuse the project's actual lab calculations in the local Node runtime."""
    try:
        rows = subprocess.run(["node", str(Path(__file__).with_name("research_precision.cjs"))],
                              input=json.dumps(inputs, allow_nan=False), text=True, encoding="utf-8",
                              capture_output=True, timeout=10, check=True)
    except subprocess.CalledProcessError as exc:
        raise ValueError(exc.stderr.strip()[:300]) from exc
    except subprocess.TimeoutExpired as exc:
        raise ValueError("Превышено время расчёта") from exc
    return json.loads(rows.stdout)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    for action in ("check-study", "check-pdf"):
        commands.add_parser(action).add_argument("path", type=Path)
    module_cmd = commands.add_parser("modules", help="Сравнить обозначения в двух таблицах Phantom 3")
    module_cmd.add_argument("left")
    module_cmd.add_argument("right")
    module_cmd.add_argument("--out", required=True)
    precision = commands.add_parser("precision", help="Точность результатов учебных опытов")
    precision.add_argument("--inputs")
    precision.add_argument("--out", required=True)
    for action in ("list", "review", "verify", "coverage", "changes"):
        sub = commands.add_parser(action)
        if action in ("changes", "coverage"):
            sub.add_argument("--decisions", help="Файл JSON с ручными решениями по выдержкам")
        else:
            sub.add_argument("export")
        if action == "coverage":
            sub.add_argument("--catalog")
            sub.add_argument("--repositories", help="Необязательная выгрузка GitHub API /orgs/dji-sdk/repos")
        if action == "changes":
            sub.add_argument("--pending", action="store_true", help="Заготовка решений по спорным пунктам")
        if action in ("review", "coverage", "changes"):
            sub.add_argument("--out", required=True)
        if action in ("review", "verify"):
            sub.add_argument("--author", required=True)
        if action == "review":
            for name in ("id", "reviewer", "field", "quote", "comment", "argument"):
                sub.add_argument("--" + name, required=True)
        if action == "verify":
            sub.add_argument("reviews", nargs="+")
    args = parser.parse_args(argv)
    if args.action in ("check-study", "check-pdf"):
        info = (evidence.check_document(args.path) if args.action == "check-pdf"
                else evidence.check_study(args.path, read(ASSETS / "research-data.json")["apps"]))
        print(json.dumps(info, ensure_ascii=False))
        return
    if args.action == "modules":
        data = read(ASSETS / "research-data.json")
        left, right = [read(x) if x.endswith(".json") else x for x in (args.left, args.right)]
        result = json.dumps(dict(source=evidence.WIKI, rows=evidence.compare_modules(data, left, right)),
                            ensure_ascii=False, indent=2)
    elif args.action == "precision":
        report_rows = precision_report(read(args.inputs) if args.inputs else {})
        result = ('<!doctype html><html lang="ru"><meta charset="utf-8"><title>Пределы расчётов</title>'
                  '<meta name="viewport" content="width=device-width">'
                  '<style>body{max-width:72rem;margin:auto;padding:1rem;font:16px system-ui;color:#142942}'
                  'td{padding:.5rem;border-bottom:1px solid #bcd}tr:first-child{background:#dfedff}'
                  '@media(max-width:700px){table{display:block;overflow-x:auto}}</style>'
                  '<h1>Пределы расчётов SkyShelf</h1><p>Синтетические данные. Шаг задания и округление '
                  'показывают точность представления. Погрешность реальных датчиков неизвестна.</p>'
                  + table([("Опыт", "Показатель", "Результат", "Шаг входа", "Предел вывода")] + report_rows)
                  + '</html>')
    elif args.action in ("changes", "coverage"):
        decisions = read(args.decisions) if args.decisions else []
        if args.action == "coverage":
            result = report(read(args.catalog) if args.catalog else [], decisions,
                            read(args.repositories) if args.repositories else None)
        else:
            releases = release_changes(read(ASSETS / "firmware.json"), decisions)
            rows = releases
            if args.pending:
                rows = [dict(name=r["name"], version=r["version"], bin=r["bin"], text=item["text"],
                             kind="disputed", reason="", source="")
                        for r in releases for item in r["items"] if item["kind"] == "disputed"]
            result = json.dumps(rows, ensure_ascii=False, indent=2)
    else:
        notes = cards(read(args.export))
        if args.action == "list":
            for item in notes.values():
                print(json.dumps(item, ensure_ascii=False))
            return
        if args.action == "verify":
            for path in args.reviews:
                row = read(path)
                verify(notes, row, args.author)
                print("Совпадает", json.dumps(row, ensure_ascii=False))
            return
        review = {k: v for k, v in vars(args).items() if k not in ("action", "export", "out")}
        review.update(format=REVIEW, date=date.today().isoformat(), sha256=digest(notes, args.id))
        verify(notes, review, args.author)
        result = json.dumps(review, indent=2, ensure_ascii=False)
    with Path(args.out).open("x", encoding="utf-8") as stream:
        stream.write(result + "\n")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, RecursionError) as error:
        raise SystemExit(str(error)) from error
