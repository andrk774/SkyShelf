"""Release checks on tiny fixtures. No credentials, Gradle or network required."""
import hashlib
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile, ZipInfo

from tools import preflight as p


class ReleaseChecks(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    def apk(self, path, year=2020, code=b'first', extra=False):
        with ZipFile(self.root/path, 'w') as z:
            z.writestr(ZipInfo('classes.dex', (year, 1, 1, 0, 0, 0)), code)
            if extra:
                z.writestr('lib/arm64-v8a/example.so', b'example')
                z.writestr('META-INF/LICENSE', b'example')
        return self.root/path

    def test_scan_blocks_before_archive_and_does_not_echo_token(self):
        target = self.root / 'test.cfg'
        token = b'ghp_' + b'X' * 36
        with patch.object(p, 'ROOT', self.root), patch.object(p, 'git', return_value=b'test.cfg\x00'):
            target.write_bytes(b' ' * 65534 + token)
            with self.assertRaises(ValueError) as error:
                p.main(['scan'])
            self.assertIn('test.cfg', str(error.exception))
            self.assertNotIn(token.decode(), str(error.exception))
            target.write_text('DJI_KEY_4=' + 'x' * 24)
            self.assertRaises(ValueError, p.scan)
            target.write_text("DJI_KEY_4=providers.environmentVariable('DJI_KEY_4')")
            self.assertIn('1', p.scan())

    def test_reproducibility(self):
        first = self.apk('one.apk')
        equal = self.apk('two.apk')
        self.assertTrue(p.compare(first, equal)['identical'])
        later = self.apk('later.apk', year=2021)
        diff = p.compare(first, later)
        self.assertEqual(diff['timestamps'], ['classes.dex'])
        self.assertEqual(diff['content'], [])
        changed = self.apk('another.apk', code=b'second', extra=True)
        report = self.root / 'report.json'
        self.assertEqual(1, p.main(['compare', str(changed), str(first), '--out', str(report)]))
        diff = json.loads(report.read_text())
        self.assertEqual(diff['content'], ['classes.dex'])
        self.assertEqual(diff['timestamps'], [])
        self.assertIn('META-INF/LICENSE', diff['removed'])

    def test_rebuild_runs_in_separate_directories(self):
        seen = []
        def run(argv, cwd, check, stdout):
            self.assertNotIn(cwd, seen)
            self.assertIn('--no-build-cache', argv)
            self.assertIn(':app:assembleOfflineRelease', argv)
            self.assertEqual(list(cwd.iterdir()), [])
            seen.append(cwd)
            folder = cwd/'app/build/outputs/apk/offline/release'
            folder.mkdir(parents=True)
            self.apk(folder/'app-offline-release-unsigned.apk')
        with patch.object(p, 'git', return_value=b''), patch.object(p.subprocess, 'run', side_effect=run):
            self.assertTrue(p.rebuild('offline')['identical'])
            self.assertEqual(len(seen), 2)

    def test_runtime_licenses_and_unresolved(self):
        cache = self.root / 'caches/modules-2/files-2.1/example/a/1.0/fingerprint'
        cache.mkdir(parents=True)
        (cache/'a.pom').write_text('<project xmlns="urn:maven"><licenses><license><name>MIT</name>'
                                   '</license></licenses></project>')
        graph = {'home': str(self.root), 'modules': {
            'msdk4DebugRuntimeClasspath': [['example', 'a', '1.0'], ['example', 'b', '2.0']],
            'msdk4ReleaseRuntimeClasspath': []}}
        debug = self.apk('app-msdk4-debug.apk', extra=True)
        release = self.apk('app-msdk4-release-unsigned.apk')
        with patch.object(p, 'resolved', return_value=graph):
            a, b = p.inventory([debug, release])
        self.assertEqual(a['runtime'][0]['licenses'][0]['name'], 'MIT')
        self.assertTrue(a['runtime'][1]['manual_review'])
        self.assertEqual(b['runtime'], [])
        self.assertIn('META-INF/LICENSE', a['embedded'])
        self.assertEqual(b['sha256'], hashlib.sha256(release.read_bytes()).hexdigest())

    def test_change_list_and_limits(self):
        path = self.root / 'progress-875.csv'
        body = 'ID;Статус;Идея;Ожидаемый результат;Заметки\n'
        for i, status in enumerate(['Частично', 'Осталось', 'Реализовано'], 1):
            body += f'{i};{status};Пункт {i};Проверка;tests/test_preflight.py\n'
        path.write_text(body, encoding='utf-8-sig')
        content = p.notes(path, 'a'*40)
        limits, done = content.split('## Принятые изменения')
        self.assertIn('Пункт 1', limits)
        self.assertIn('Пункт 2', limits)
        self.assertNotIn('Пункт 3', limits)
        self.assertIn('Пункт 3', done)
        self.assertIn('csv#L4', done)
        path.write_text(body.replace('Частично', 'нет статуса'), encoding='utf-8')
        self.assertRaises(ValueError, p.notes, path, 'a'*40)

    def test_download_version_and_hashes(self):
        paths = ['SkyShelf-3.2-hub.apk', 'SkyShelf-3.2-offline.apk', 'SkyShelf-Server-3.2.zip']
        artifacts = {name: name.encode() for name in paths}
        artifacts['SHA256SUMS'] = ''.join(f'{hashlib.sha256(v).hexdigest()}  {k}\n'
                                          for k, v in artifacts.items()).encode()
        body = '\n'.join(f'[x]({p.REPO}/releases/download/v3.2/{k})' for k in artifacts)
        for name, data in artifacts.items():
            (self.root/name).write_bytes(data)
        (self.root/'README.md').write_text(body)
        def download(url, timeout):
            return io.BytesIO(artifacts[url.split('/')[-1]])
        with patch.object(p, 'ROOT', self.root):
            self.assertIn('4 ссылки', p.links('3.2', self.root, download))
            self.assertRaises(ValueError, p.links, '3.1', self.root, download)
            self.assertRaises(ValueError, p.downloads, body.replace('hub.apk', 'offline.apk'), '3.2')
            artifacts[paths[0]] = b'wrong file'
            self.assertRaises(ValueError, p.links, '3.2', self.root, download)
