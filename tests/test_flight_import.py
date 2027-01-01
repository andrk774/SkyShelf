"""Small fixtures for the offline SkyShelf folder importer and SHA-256 catalog."""
from contextlib import redirect_stdout
import hashlib
import io
import json
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
import tracemalloc
import unittest
from unittest.mock import patch

from tools import flight_import as cli

ROOT = Path(__file__).resolve().parents[1]


def point(i):
    return (str(i)+',55.1,60.2,5,1,90,12.3,16,8,-1\n').encode()


def data(n):
    return cli.HEADER+b'\n'+b''.join(map(point,range(n)))


class Queue(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.source = self.home/'logs'
        self.source.mkdir()
        self.out = self.home/'export'
        self.manifest = self.home/'catalog.jsonl'
        self.console = io.StringIO()
        hide = redirect_stdout(self.console)
        hide.__enter__()
        self.addCleanup(hide.__exit__,None,None,None)

    def run_tool(self,cmd,*args):
        return cli.main([cmd,*[str(x) for x in args]])

    def test_rolling_parts(self):
        source = self.source/'sample.csv'
        source.write_bytes(b'\xef\xbb\xbf'+data(3601))
        before = cli.fingerprint(source)
        self.assertEqual(self.run_tool('import',self.source,self.out),0)
        self.assertEqual(cli.fingerprint(source),before)
        files = sorted(self.out.glob('*/part-*.csv'))
        self.assertEqual(len(files),2)
        self.assertEqual(sum(1 for _ in files[0].read_bytes().splitlines()),3601)
        self.assertIn(b'\r\n3600,',files[1].read_bytes())
        rows = [json.loads(x) for x in (files[0].parent/'parts.jsonl').read_bytes().splitlines()]
        self.assertEqual([(x['rows'],x['first_ms'],x['last_ms']) for x in rows],
                         [(3600,0,3599),(1,3600,3600)])
        self.assertEqual(self.run_tool('verify',self.out,self.out/cli.MANIFEST),0)

    @unittest.skipUnless(shutil.which('node'),'node for core.js compatibility')
    def test_actual_core(self):
        javascript = """
const Core = require('./app/src/main/assets/core.js')
const fs = require('fs')
const play = Core.demo()
play.push([92000, null, null, 1.2e-7, null, 0, null, null, 0, 0])
if (process.argv.length===1) process.stdout.write(Core.csv(play))
else {
  const rows = process.argv.slice(1).flatMap(path=>Core.parseCsv(fs.readFileSync(path,'utf8')))
  require('assert').deepStrictEqual(rows,play)
}
"""
        command = ['node','-e',javascript]
        source = self.source/'демо.CSV'
        source.write_bytes(subprocess.check_output(command,cwd=ROOT))
        self.assertEqual(self.run_tool('import',self.source,self.out,'--rows',20),0)
        files = sorted(self.out.glob('*/part-*.csv'))
        self.assertEqual(len(files),5)
        subprocess.run([*command,*map(str,files)],cwd=ROOT,check=True)

    def test_nested_queue_failure_preserves_good_files(self):
        folder = self.source/'каталог'
        folder.mkdir()
        (folder/'ok.csv').write_bytes(data(2))
        (folder/'invalid.csv').write_bytes(data(5)+point(1))
        (self.source/'ok.csv').write_bytes(data(1))
        (self.source/'ignored.txt').write_bytes(b'')
        self.assertEqual(self.run_tool('import',self.source,self.out,'--no-gps','--rows',2),2)
        status = {r['source']:r for r in map(json.loads,(self.out/'results.jsonl').read_text().splitlines())}
        self.assertEqual(len(status),3)
        self.assertEqual(status['каталог/ok.csv']['status'],'ok')
        self.assertIn('Строка 7',status['каталог/invalid.csv']['reason'])
        self.assertEqual(status['ok.csv']['rows'],1)
        self.assertFalse(list(self.out.glob('.partial-*')))
        self.assertEqual(len(list(self.out.glob('flight-*'))),2)
        for part in self.out.glob('*/part-*.csv'):
            self.assertIn(b'0,,,5,',part.read_bytes())
        self.assertEqual(self.run_tool('verify',self.out,self.out/cli.MANIFEST),0)

    def test_no_output_in_source_or_overwrite(self):
        (self.source/'test.csv').write_bytes(data(2))
        for bad in [self.source,self.source/'sub',self.home]:
            with self.assertRaises(ValueError):
                cli.import_queue(self.source,bad)
        with self.assertRaises(ValueError):
            cli.import_queue(self.source,self.out,limit=3601)
        self.assertEqual(self.run_tool('import',self.source,self.out),0)
        with self.assertRaises(ValueError):
            self.run_tool('import',self.source,self.out)

    def test_read_errors(self):
        for bad in (b'',b'bad header',cli.HEADER+b'\n',data(1)+b'\n'+point(1),
                    data(1)+b'0'*cli.LINE+b'\n',data(1)+b'1,2',data(1)+point(0)):
            with self.subTest(length=len(bad)), self.assertRaises(ValueError):
                list(cli.samples(io.BytesIO(bad)))
        template=point(1).strip().split(b',')
        for index,value in [(0,b'1.5'),(0,b'8640000000000001'),(0,b'-1'),(1,b''),(1,b'91'),
                            (2,b'-181'),(3,b'NaN'),(4,b'1e999'),(5,b'101'),(6,b'+2'),
                            (6,b'=1+2'),(7,b'1_2'),(9,b'1000001')]:
            cells = template.copy()
            cells[index]=value
            with self.subTest(value=value),self.assertRaises(ValueError):
                cli.row(b','.join(cells),-1,False)
        with self.assertRaises(ValueError):
            cli.row(b'1,0,0,,,,,,,',-1,False)

    def test_memory_is_bounded(self):
        class Generated:
            def __init__(self, count):
                self.left = count
                self.n = -1

            def readline(self, limit):
                if limit!=cli.LINE+1:
                    raise AssertionError('unbounded read')
                self.n += 1
                if self.n==0:
                    return cli.HEADER+b'\n'
                return point(self.n) if self.n<=self.left else b''

        def peak(count):
            tracemalloc.start()
            try:
                self.assertEqual(sum(1 for _ in cli.samples(Generated(count))),count)
                return tracemalloc.get_traced_memory()[1]
            finally:
                tracemalloc.stop()
        small = peak(100)
        large = peak(20000)
        self.assertLess(large,small+131072)

    def test_arbitrary_folder(self):
        folder = self.source/'русский каталог'
        folder.mkdir()
        firmware = folder/'sample.bin'
        firmware.write_bytes(b'123')
        remove = folder/'archive.zip'
        remove.write_bytes(b'')
        self.assertEqual(self.run_tool('catalog',self.source,self.manifest),0)
        self.assertIn(hashlib.sha256(b'123').hexdigest(),self.manifest.read_text())
        self.assertEqual(self.run_tool('verify',self.source,self.manifest),0)
        self.assertEqual(self.run_tool('verify',self.source,self.manifest),0)
        firmware.write_bytes(b'321')
        remove.unlink()
        (self.source/'new.dat').touch()
        self.assertEqual(self.run_tool('verify',self.source,self.manifest),2)
        for message in ('изменён','отсутствует','добавлен'):
            self.assertIn(message,self.console.getvalue())
        with self.assertRaises(ValueError):
            self.run_tool('catalog',self.source,self.manifest)

    def test_bad_manifest(self):
        payload=cli.record(dict(path='file',size=0,sha256='0'*64))
        for content in (b'',cli.MAGIC,cli.MAGIC+payload,
                        cli.MAGIC+payload.replace(b'file',b'../file'),
                        cli.MAGIC+payload+payload,
                        cli.MAGIC+payload+cli.record(dict(files=1,entries_sha256='0'*64)),
                        cli.MAGIC+b'x'*(cli.CHUNK+1)):
            self.manifest.write_bytes(content)
            with self.assertRaises((ValueError,sqlite3.Error)):
                self.run_tool('verify',self.source,self.manifest)

    def test_unreadable_or_changed_file(self):
        source=self.source/'sample.bin'
        source.touch()
        with self.assertRaises(ValueError):
            with cli.stable(source):
                source.write_bytes(b'update')
        with patch.object(cli,'fingerprint',side_effect=OSError('disk')), self.assertRaises(OSError):
            cli.catalog(self.source,self.manifest)
        self.assertFalse(self.manifest.exists())
        self.assertFalse(list(self.home.glob('.catalog-*')))

    def test_symlinks_excluded(self):
        linked = self.source/'link.csv'
        try:
            linked.symlink_to(self.home/'outside')
        except OSError:
            self.skipTest('symlinks unavailable')
        self.assertEqual(self.run_tool('import',self.source,self.out),2)
        self.assertFalse(list(self.out.glob('flight-*')))
        with self.assertRaises(ValueError):
            cli.catalog(self.source,self.manifest)
        self.assertFalse(self.manifest.exists())


if __name__=='__main__':
    unittest.main()

