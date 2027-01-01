import json
from pathlib import Path
import shutil
import tempfile
import unittest
from tools import research_review as rr
from tools import research_evidence as ev


class ReviewTest(unittest.TestCase):
    def setUp(self):
        item = dict.fromkeys(rr.FIELDS, "")
        item.update(claim="Тестовая строка", id="abc", accessed="2026-01-01", checked="2026-01-01",
                    rights="Нет изображений", judgment="Факт", sourceKind="Документ DJI")
        self.data = dict(format="SkyShelf-Research-1", notes=[item, dict(item, id="def", parentID="abc")])

    def test_review(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "export.json"
            path.write_text(json.dumps(self.data))
            output = Path(tmp) / "note.json"
            args = ["review", str(path), "--out", str(output), "--id", "def", "--field", "claim",
                    "--author", "Юра", "--reviewer", "Ира", "--quote", "строка", "--comment",
                    "Уточнить", "--argument", "Отсутствует номер"]
            rr.main(args)
            with self.assertRaises(FileExistsError):
                rr.main(args)
            review = rr.read(output)
            notes = rr.cards(rr.read(path))
            rr.verify(notes, review, "Юра")
            for bad in (dict(reviewer=" юРА "), dict(argument=" "), dict(quote="нет")):
                with self.assertRaises(ValueError):
                    rr.verify(notes, {**review, **bad}, "Юра")
            for key in notes:
                notes[key]["decision"] = "Изменено"
                with self.assertRaises(ValueError):
                    rr.verify(notes, review, "Юра")
                notes[key]["decision"] = ""

    def test_cycle(self):
        self.data["notes"][0]["parentID"] = "def"
        with self.assertRaises(ValueError):
            rr.cards(self.data)

    def test_coverage(self):
        row = dict(app="DJI GO", version="3.1.50", code="35020844", source="<test>")
        html = rr.report([row, dict(row, code="99999")])
        for word in ("19 APK", "35020844", "35020848", "Охват указанных позиций · 1 из 2",
                     "Разные сборки", "&lt;test&gt;"):
            self.assertIn(word, html)
        self.assertNotIn("<test>", html)


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        self.firmware = rr.read(rr.ASSETS / "firmware.json")

    def test_all_excerpts_accounted_for(self):
        rows = rr.release_changes(self.firmware)
        self.assertEqual(len(rows), 27)
        self.assertEqual(len({(r["name"], r["version"]) for r in rows}), 27)
        for original, release in zip(self.firmware, rows):
            self.assertEqual(sum(release["counts"].values()), len(release["items"]))
            for item in release["items"]:
                self.assertIn(item["text"], item["sentence"])
                if item["origin"] == "firmware.json":
                    self.assertIn(item["sentence"], original["note"])
                else:
                    script = (rr.ASSETS / "research.js").read_text(encoding="utf-8")
                    self.assertIn("['A-1.2.7','P-1.2.6'].includes(p.key)?' Various bug fixes.'", script)
                    self.assertEqual(item["text"], "Various bug fixes.")
                    self.assertEqual(item["kind"], "fix")
        totals = {k: sum(row["counts"][k] for row in rows) for k in rr.TYPES}
        self.assertEqual(totals, dict(feature=10, fix=18, issue=0, condition=7, change=28, disputed=2))
        self.assertEqual([r["counts"]["fix"] for r in rows if r["version"] == "1.3.20"], [2, 1])

    def test_mixed_sentence(self):
        rows = rr.release_changes(self.firmware)
        mixed = next(row for row in rows if row["version"] == "1.8.80")
        self.assertEqual(mixed["counts"], dict(feature=0, fix=1, issue=0, change=3, condition=1, disputed=0))
        self.assertIn("2,7K", next(x["text"] for x in mixed["items"] if x["kind"] == "fix"))
        self.assertEqual([r["counts"]["feature"] for r in rows if r["version"] == "1.5.30"], [0, 1])

    def test_unknown_and_absent(self):
        base = self.firmware[0]
        unknown, absent = rr.release_changes([dict(base, note="Исправление обсуждается."), dict(base, note="")])
        self.assertEqual(unknown["counts"]["disputed"], 1)
        self.assertEqual(unknown["counts"]["fix"], 0)
        self.assertIsNone(absent["counts"])

    def test_manual_decision(self):
        with tempfile.TemporaryDirectory() as tmp:
            pending = Path(tmp) / "pending.json"
            html = Path(tmp) / "decided.html"
            rr.main(["changes", "--pending", "--out", str(pending)])
            drafts = rr.read(pending)
            self.assertEqual(len(drafts), 2)
            choice = dict(drafts[0], kind="issue", reason="Синтетический пример", source="<test>")
            for bad in ([choice, choice], drafts, [dict(choice, bin="stale")],
                        [dict(choice, kind="invalid")], [dict(choice, text="Изменено")]):
                with self.assertRaises(ValueError):
                    rr.release_changes(self.firmware, bad)
            rows = rr.release_changes(self.firmware, [choice])
            first, second = (r for r in rows if r["version"] == "1.3.20")
            self.assertEqual(first["counts"]["issue"], 1)
            self.assertEqual(first["counts"]["disputed"], 0)
            self.assertEqual(second["counts"]["issue"], 0)
            self.assertEqual(second["counts"]["disputed"], 1)
            pending.write_text(json.dumps([choice]))
            rr.main(["coverage", "--decisions", str(pending), "--out", str(html)])
            document = html.read_text(encoding="utf-8")
            self.assertIn("Синтетический пример", document)
            self.assertIn("&lt;test&gt;", document)
            self.assertNotIn("<test>", document)


class EvidenceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = rr.read(rr.ASSETS / "research-data.json")
        cls.samples = cls.data["apps"]

    def test_coverage_public_only_and_union(self):
        docs = ev.documents()
        self.assertEqual(len({d["sha256"] for d in docs}), 39)
        self.assertEqual(sum(len(d["versions"]) for d in docs), 311)
        for doc in docs:
            self.assertRegex(doc["sha256"], r"^[0-9a-f]{64}$")
            self.assertRegex(doc["url"], r"^https://(dl|terra-1-g)\.djicdn\.com/.+\.pdf$")
            for page, app, version in doc["versions"]:
                self.assertGreaterEqual(page, 1)
                self.assertIn(app, ev.PUBLIC_NAMES)
                self.assertRegex(version, r"^\d+\.\d+\.\d+(\.\d+)?$")
        groups = ev.public_index(self.samples)
        self.assertEqual(len(groups), 139)
        self.assertEqual(sum(bool(g["dji"]) for g in groups.values()), 122)
        self.assertEqual(sum(bool(g["codes"] and g["dji"]) for g in groups.values()), 5)
        self.assertEqual(sum(not g["codes"] for g in groups.values()), 121)
        self.assertEqual(groups["DJI GO", "3.1.50"]["codes"], {"35020844", "35020848"})
        self.assertFalse(groups["DJI GO", "3.1.38"]["codes"])
        self.assertTrue(groups["DJI GO", "3.1.38"]["external"])
        self.assertEqual(groups["DJI GO", "2.4.1"]["dji"][0][0], ev.PRESS)
        self.assertIn("DJI GO 4 · сведения DJI · 1 из 33", ev.coverage(self.samples, rr.bar))

    def test_parse_ignores_minimums_and_ios(self):
        text = ("3. DJI GO app Android version updated to v3.1.8.\nDJI Pilot App Android: v1.1.0\n"
                "DJI GO 4 app: iOS v4.3.42 or above, Android v4.3.46 or above\n"
                "DJI GO 4 app: iOS V 4.0.7, Android V 4.0.6\n"
                "\fDJI Fly App iOS: v1.15.1\nDJI Fly App Android: v1.15.2\nDJI GO 4 App Android: V 4.1.5.3")
        self.assertEqual(ev.journal_versions(text), [[1, "DJI GO", "3.1.8"], [1, "DJI GO 4", "4.0.6"],
                                                    [2, "DJI Fly", "1.15.2"], [2, "DJI GO 4", "4.1.5.3"]])
        with self.assertRaisesRegex(ValueError, "PDF"):
            ev.check_document(Path(__file__))

    def test_archived_flag_separate_from_maintenance(self):
        html = ev.repositories()
        self.assertEqual(html.count("прекратила обновления"), 2)
        self.assertIn("Deprecated", html)
        self.assertIn(ev.MOBILE_DOCS, html)
        self.assertIn("Cloud-API-2", html)
        self.assertIn("archived=false", html)
        row = dict(name="RoboMaster-SDK", full_name="dji-sdk/RoboMaster-SDK", archived=True,
                   pushed_at="2026-01-01T00:00:00Z")
        updated = ev.repositories([row])
        self.assertIn("Архив · только чтение", updated)
        self.assertIn("Перепроверьте README", updated)
        self.assertIn("Нет в приложенной выгрузке", updated)
        for bad in ([row, row], [dict(row, archived="false")], [dict(row, full_name="fork/RoboMaster-SDK")]):
            with self.assertRaises(ValueError):
                ev.repository_flags(bad)

    def test_credits_bound_to_sample_identity(self):
        text = ev.credits(self.samples)
        self.assertIn("Gradient · подтверждений 19", text)
        self.assertIn("GLAnimation · подтверждений 13", text)
        self.assertEqual(text.count("RecyclerView · подтверждений 1"), 2)
        self.assertIn(ev.TERMS, text)
        self.assertIn(ev.APACHE, text)
        with self.assertRaises(ValueError):
            ev.credits(list(reversed(self.samples)))
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "apk_study").mkdir()
            for name in ("android_catalog.json", "apk_study/coverage.json"):
                (root / name).write_text(json.dumps(self.samples))
            files = root / "apk_study/files.json"
            files.write_text(json.dumps(ev.SIGNALS))
            self.assertEqual(ev.check_study(root, self.samples)["builds"], 19)
            files.write_text("{}")
            with self.assertRaises(ValueError):
                ev.check_study(root, self.samples)

    def test_all_modules_and_ambiguity(self):
        self.assertEqual(len(ev.ROLES), 24)
        indexes = [ev.module_rows(self.data, key) for key in self.data["packages"]]
        self.assertEqual(sum(map(len, indexes)), 489)
        self.assertEqual(set().union(*indexes), set(ev.ROLES))
        for key, (_, role) in ev.ROLES.items():
            self.assertEqual(ev.module_id("m" + key), key)
            self.assertEqual(ev.module_id(role), key)
        for ambiguous in ("ESC firmware", "RC USB controller", "RC FPGA bitstream", "MC", 306, "m9999"):
            with self.assertRaises(ValueError):
                ev.module_id(ambiguous)
        same = different = 0
        for key in self.data["packages"]:
            if key.startswith("A-") and "P"+key[1:] in self.data["packages"]:
                pair = ev.compare_modules(self.data, key, "P"+key[1:])
                same += sum(x["status"] == "Совпадает SHA-256" for x in pair)
                different += sum(x["status"] == "Содержимое отличается" for x in pair)
        self.assertEqual((same, different), (181, 24))

    def test_aliases_do_not_claim_equality(self):
        data = self.data
        row = ev.module_rows(data, "A-1.11.20")["1701"]
        block = dict(id="VPS sonar", size=row["size"], version=row["version"])
        pair = ev.compare_modules(data, "A-1.11.20", {"blocks": [block]})
        self.assertEqual(next(x for x in pair if x["id"] == "1701")["status"], "Содержимое не проверено")
        with self.assertRaises(ValueError):
            ev.module_rows(data, {"blocks": [block, dict(block, id="m1701")]})
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "export.json"
            path.write_text(json.dumps({"blocks": [dict(block, sha256=row["sha256"])]}))
            target = path.with_name("comparison.json")
            rr.main(["modules", str(path), "A-1.11.20", "--out", str(target)])
            self.assertEqual(sum(x["status"] == "Совпадает SHA-256" for x in rr.read(target)["rows"]), 1)


@unittest.skipUnless(shutil.which("node"), "Node required to run SkyShelf lab models")
class PrecisionTest(unittest.TestCase):
    def test_limits_and_intervals(self):
        rows = rr.precision_report({})
        self.assertEqual(len(rows), 35)
        self.assertEqual({row[0] for row in rows}, {"Угол", "Оптика", "Датчик", "Порог", "Карта", "RAW"})
        self.assertTrue(all(len(row) == 5 and all(row) for row in rows))
        limits = {r[1]: r for r in rows}
        self.assertIn("94,8…96,0°", limits["Поле зрения A"][4])
        self.assertEqual(limits["Поле EFL"][2], "2,82 мм")
        self.assertIn("1/150", limits["Средние X / Y / Z"][4])
        self.assertIn("Служебные коды", limits["Пара выходов"][4])
        self.assertEqual(limits["Слово"][2], "2345")

    def test_boundaries(self):
        rows = rr.precision_report(dict(lens=[2,0,0,6.2,12,0.1], empty=True, noCard=True,
                                        threshold=[2.3456,41,40], saturated=True))
        values = {r[1]: r[2] for r in rows}
        self.assertEqual(values["Поле зрения B"], "Нет расчёта")
        self.assertEqual(values["Окно пусто"], "Нет расчёта")
        self.assertEqual(values["Пара выходов"], "2345 / 2345")
        self.assertIn("Карты нет", values["Попытки и ответ"])
        for bad in ({"angle":[1,8192]}, {"lens":[4,1,26,6.25,12,0.1]}, {"noCard":2}, {"unknown": []}):
            with self.assertRaises(ValueError):
                rr.precision_report(bad)
