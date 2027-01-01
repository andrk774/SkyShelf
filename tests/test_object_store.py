"""Tiny local replicas and an in-memory S3 client. Never open the network."""
from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

from tools import object_store as obj


class ObjectStore(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name).resolve()
        self.base = root/'archive'/('b'*24)
        self.report = self.base/'reports'/'report.json'
        self.report.parent.mkdir(parents=True)
        (self.base/'media').mkdir()
        self.dest = root/'store'
        self.store = obj.Disk(self.dest, self.base)
        self.ids, self.originals, rows = [], {}, []
        for i, content in enumerate([b'one', b'twenty', b'twenty']):
            key = str(uuid4())
            path = 'media/'+('server-' if i == 2 else '')+key+'-'+obj.digest(content)+'.jpg'
            rows.append(dict(kind='media', id=key, path=path, name='../portrait.jpg', source_date=None))
            (self.base/path).write_bytes(content)
            self.originals[self.base/path] = content
            self.ids.append(key)
        rows.append(dict(kind='flights', id='a'*64, path='flights/log.json'))
        self.receipt = dict(entries=rows, server='https://example.test:443', check='verified', pending=0,
                            differences=[])
        self.write_report()

    def write_report(self):
        self.report.write_bytes(obj.canonical(self.receipt))

    def copy(self, store=None):
        return obj.upload(self.report, store or self.store, *obj.select(self.report, [], 5))

    def test_plan_and_endpoint_opt_in(self):
        command = [str(self.report), str(self.dest), '--min-mib', '0', '--id', self.ids[0]]
        output = io.StringIO()
        with redirect_stdout(output):
            obj.main(command)
            self.assertFalse(self.dest.exists())
            with patch.object(obj, 'S3') as client:
                obj.main([str(self.report), 's3://private/folder', '--min-mib', '0'])
                client.assert_not_called()
            obj.main(command + ['--apply'])
        manifest = next(self.dest.rglob('*.json'))
        self.assertEqual(list(json.loads(manifest.read_bytes())['links']), [self.ids[0]])
        with redirect_stdout(output):
            obj.main([str(self.report), str(self.dest), '--verify', manifest.stem])
        self.assertIn('Проверено связей 1', output.getvalue())

    def test_media_deduplication_and_missing_source(self):
        code = self.copy()
        self.assertEqual(code, self.copy())
        self.assertEqual(len([p for p in self.dest.rglob('*') if p.is_file()]), 2)
        for path, payload in self.originals.items():
            self.assertEqual(path.read_bytes(), payload)
            self.assertEqual(path.stat().st_nlink, 1)
        (self.base/'media').rename(self.base/'moved')
        self.assertEqual(obj.verify(self.report, self.store, code), 2)

    def test_changed_object_not_replaced(self):
        code = self.copy()
        file = next(self.dest.rglob(obj.digest(b'twenty')))
        file.write_bytes(b'broken')
        self.assertRaises(obj.Problem, obj.verify, self.report, self.store, code)
        self.assertRaises(obj.Problem, self.copy)
        self.assertEqual(file.read_bytes(), b'broken')

    def test_id_link_uses_report_even_if_manifest_rehashed(self):
        file = self.dest/obj.manifest_key(self.base, self.copy())
        data = json.loads(file.read_bytes())
        data['links'][self.ids[1]]['id'] = self.ids[2]
        modified = obj.canonical(data)
        wrong = obj.digest(modified)
        (self.dest/obj.manifest_key(self.base, wrong)).write_bytes(modified)
        self.assertRaises(obj.Problem, obj.verify, self.report, self.store, wrong)
        self.receipt['server'] = 'https://different.test:443'
        self.write_report()
        self.assertRaises(obj.Problem, obj.verify, self.report, self.store, file.stem)

    def test_refuse_unsafe_paths_and_duplicates(self):
        self.assertRaises(obj.Problem, obj.Disk, self.base/'inside', self.base)
        self.assertRaises(obj.Problem, obj.select, self.report, [str(uuid4())], 0)
        rows = self.receipt['entries']
        rows.append(rows[0])
        self.write_report()
        self.assertRaises(obj.Problem, self.copy)
        rows.pop()
        rows[0]['path'] = '../media/other.jpg'
        self.write_report()
        self.assertRaises(obj.Problem, self.copy)
        self.assertFalse(self.dest.exists())

    def test_interrupted_copy_publishes_no_manifest(self):
        with patch.object(obj.shutil, 'copyfileobj', side_effect=OSError('disk full')):
            self.assertRaises(OSError, self.copy)
        self.assertFalse(any(p.is_file() for p in self.dest.rglob('*')))
        self.assertEqual(obj.verify(self.report, self.store, self.copy()), 2)

    def test_s3_conditional_put_and_verification(self):
        blobs = {}
        class Conflict(Exception):
            response = {'ResponseMetadata': {'HTTPStatusCode': 412}}
        class FakeS3:
            def put_object(self, *, Bucket, Key, Body, ContentLength, IfNoneMatch):
                if (Bucket, IfNoneMatch) != ('local-test', '*'):
                    raise AssertionError()
                if Key in blobs:
                    raise Conflict()
                blobs[Key] = Body.read(ContentLength)
            def get_object(self, *, Bucket, Key):
                return {'Body': io.BytesIO(blobs[Key])}
        store = obj.S3('s3://local-test/prefix', client=FakeS3())
        code = self.copy(store)
        self.assertEqual(code, self.copy(store))
        self.assertEqual(len(blobs), 2)
        self.assertTrue(all(key.startswith('prefix/') for key in blobs))
        blobs[next(iter(blobs))] = b'changed'
        self.assertRaises(obj.Problem, self.copy, store)
        self.assertRaises(obj.Problem, obj.S3, 's3://local-test', 'http://example.test', FakeS3())


if __name__ == '__main__':
    unittest.main()
