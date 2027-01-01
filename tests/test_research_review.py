import json
from pathlib import Path
import tempfile
import unittest
from tools import research_review as rr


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
