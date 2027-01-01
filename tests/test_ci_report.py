"""Exercise resource ownership and Actions histories without the network or Android SDK."""
import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
import ci_report


def warning(name):
    return f'warn: removing resource app.skyshelf.v5:{name} without required default value.'


class ReportTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name)
        self.gradle = self.base / 'gradle'
        self.app = self.base / 'app'
        self.res = self.app / 'src/main/res'
        (self.res / 'values-fr').mkdir(parents=True)
        self.log = self.base / 'build.log'

    def aar(self, group='com.dji', module='dji-sdk-v5-aircraft', version='5.21.0', **files):
        folder = self.gradle / 'caches/modules-2/files-2.1' / group / module / version / 'fixture'
        folder.mkdir(parents=True, exist_ok=True)
        aar = folder / 'library.aar'
        with ZipFile(aar, 'w') as archive:
            for path, contents in files.items():
                archive.writestr(path, contents)
        return aar

    def summary(self, *messages):
        self.log.write_text('\n'.join(messages), encoding='utf-8')
        capture = io.StringIO()
        with contextlib.redirect_stdout(capture):
            groups = ci_report.warning_report(self.log, self.base, self.gradle)
        return groups, capture.getvalue()

    def cli(self, *args):
        result = subprocess.run([sys.executable, ROOT/'tools/ci_report.py', *args], capture_output=True,
                                text=True, env={**os.environ, 'GRADLE_USER_HOME': str(self.gradle)})
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout

    def test_resource_provenance(self):
        (self.res / 'values-fr/strings.xml').write_text(
            '<resources><string name="own">PRIVATE</string><item type="dimen" name="common">1dp</item></resources>')
        (self.res / 'drawable').mkdir()
        (self.res / 'drawable/icon.xml').write_text('<vector/>')
        (self.app / 'build.gradle').write_text('resValue "string", "revision", "generated"')
        self.aar(**{
            'R.txt': 'int string flight_forbid_warn_alert_txt 0x7f012345\nint dimen common 0x0',
            'res/values-fr/aliases.xml': '<resources><string name="from_xml">PRIVATE</string></resources>',
        })
        self.aar('com.example', 'dji-lookalike', **{'R.txt': 'int string other_lib 0x0'})
        first = warning('string/flight_forbid_warn_alert_txt')
        groups, text = self.summary(first, '\033[31m'+first+'\033[0m', warning('string/from_xml'),
                                    warning('string/own'), warning('drawable/icon'), warning('string/revision'),
                                    warning('dimen/common'), warning('string/other_lib'), warning('string/dji_unknown'),
                                    warning('dimen/own'), 'WARNING: SECRET INPUT')
        self.assertEqual(groups['Ресурсы SkyShelf'], {'drawable/icon': 1, 'string/own': 1, 'string/revision': 1})
        self.assertEqual(groups['Ресурсы DJI'], {'string/flight_forbid_warn_alert_txt': 2, 'string/from_xml': 1})
        self.assertEqual(groups['Источник не определён'],
                         {'dimen/common': 1, 'string/other_lib': 1, 'string/dji_unknown': 1, 'dimen/own': 1})
        self.assertIn('| Прочие предупреждения | — | 1 |', text)
        self.assertNotIn('SECRET', text)
        self.assertNotIn('PRIVATE', text)

    def test_missing_cache_bad_archive_and_other_version(self):
        name = 'string/dji_resource'
        groups, _ = self.summary(warning(name))
        self.assertIn(name, groups['Источник не определён'])
        (self.app / 'build.gradle').write_text("msdk5Implementation 'com.dji:dji-sdk-v5-aircraft:5.21.0'")
        self.aar(version='5.0.0', **{'R.txt': 'int string dji_resource 0x1'})
        self.aar().write_bytes(b'not an archive')
        groups, text = self.summary(warning(name))
        self.assertIn(name, groups['Источник не определён'])
        self.assertIn('Не удалось прочитать источников · 1', text)

    def test_source_locations_only(self):
        path = self.app / 'src/main/java/Example.java'
        path.parent.mkdir()
        path.touch()
        groups, text = self.summary(f'{path}:41: warning: secret_token_value', 'unrelated line')
        self.assertEqual(groups['Код SkyShelf'], {'app/src/main/java/Example.java:41': 1})
        self.assertNotIn(str(self.base), text)
        self.assertNotIn('secret_token_value', text)

    def test_cli_with_gradle_home(self):
        self.aar(**{'res/values-ru/strings.xml': '<resources><string name="in_archive">X</string></resources>'})
        self.log.write_text(warning('string/in_archive')+'\n')
        self.assertIn('| Ресурсы DJI | 1 | 1 |', self.cli('--warnings', self.log))
        self.log.write_text('BUILD SUCCESSFUL')
        self.assertIn('| Ресурсы DJI | 0 | 0 |', self.cli('--warnings', self.log))

    def jobs(self, filename, *jobs):
        path = self.base / filename
        path.write_text(json.dumps({'jobs': jobs}))
        return path

    @staticmethod
    def job(sha, job, *results):
        return {'head_sha': sha, 'name': job, 'steps': [{'name': k, 'conclusion': v} for k, v in results]}

    def test_step_durations_latest_first_and_sorted(self):
        job = self.job('a'*40, 'Offline | <API>', ('quick', 'success'), ('long', 'success'), ('waiting', None))
        job['steps'][0].update(started_at='2026-03-10T12:00:00Z', completed_at='2026-03-10T12:00:07Z')
        job['steps'][1].update(started_at='2026-03-10T13:00:00+01:00', completed_at='2026-03-10T12:02:04Z')
        older = self.job('a'*40, 'older', ('old-step', 'success'))
        older['steps'][0].update(started_at='2026-03-10T10:00:00Z', completed_at='2026-03-10T11:00:00Z')
        text = self.cli(self.jobs('new.json', job), self.jobs('old.json', older))
        self.assertLess(text.index('| 124 | Offline / &lt;API&gt; | long |'), text.index('| 7 |'))
        self.assertNotIn('old-step', text)
        self.assertNotIn('waiting', text)

    def test_retry_does_not_hide_failure(self):
        sha = 'a'*40
        recent = self.job(sha, 'MSDK 5', ('test', 'success'), ('steady', 'success'), ('ignored', 'skipped'))
        earlier = self.job(sha, 'MSDK 5', ('test', 'failure'), ('steady', 'success'), ('ignored', 'failure'))
        text = self.cli(self.jobs('new.json', recent), self.jobs('old.json', earlier))
        self.assertIn('aaaaaaaaaa · MSDK 5 · test', text)
        self.assertNotIn('steady', text)
        self.assertNotIn('ignored', text)

    def test_no_mixing_other_commits_variants_or_steps_in_one_attempt(self):
        recent = self.job('a'*40, 'Offline', ('test', 'success'), ('repeat', 'success'), ('repeat', 'failure'))
        other = self.job('b'*40, 'Offline', ('test', 'failure'))
        flavor = self.job('a'*40, 'Hub', ('test', 'failure'))
        text = self.cli(self.jobs('new.json', recent), self.jobs('old.json', other, flavor))
        self.assertIn('расхождений не найдено', text)


if __name__ == '__main__':
    unittest.main()
