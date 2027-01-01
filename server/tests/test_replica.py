"""Offline replica tests with an ephemeral TLS API listening only on loopback."""
from contextlib import redirect_stderr, redirect_stdout
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from uuid import uuid4
from unittest.mock import patch
import errno
import hashlib
import io
import json
import shutil
import ssl
import subprocess
import tempfile
import threading
import unittest

from server import replica

USER = 'api-user'
PASSWORD = str(uuid4())
TOKEN = str(uuid4())
OWNER = str(uuid4())
KEY = str(uuid4())
ZIP = str(uuid4())
ROUTE = str(uuid4())
FLIGHT = 'b'*64
PICTURE = b'\xff\xd8test-image'
ARCHIVE = b'ab'
DATE = '2026-05-15T12:00:00Z'


def fake_file(key, name, kind, data):
    return dict(id=key, name=name, kind=kind, sha256=hashlib.sha256(data).hexdigest(),
                size=len(data), created_at=DATE)


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def send(self, data, status=200):
        if not isinstance(data,bytes):
            data = json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        self.server.operations.append(('POST',self.path))
        data = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        if self.path == '/api/login' and data.get('username') == USER and data.get('password') == PASSWORD:
            self.send(dict(token=TOKEN,user=dict(id=OWNER)))
        elif self.path == '/api/logout' and self.headers.get('Authorization') == 'Bearer '+TOKEN:
            self.send(dict(ok=True))
        else:
            self.send({},401)

    def do_GET(self):
        self.server.operations.append(('GET',self.path))
        if self.headers.get('Authorization') != 'Bearer '+TOKEN:
            return self.send({},401)
        errors = self.server.failures.get(self.path)
        if errors:
            return self.send({},errors.pop(0))
        if self.path not in self.server.objects:
            return self.send({},404)
        self.send(self.server.objects[self.path])


@unittest.skipUnless(shutil.which('openssl'),'openssl needed for ephemeral test certificate')
class ReplicaAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        certs = tempfile.TemporaryDirectory()
        cls.addClassCleanup(certs.cleanup)
        cls.ca = Path(certs.name)/'ca.crt'
        key = Path(certs.name)/'key.pem'
        subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-keyout',str(key),
                        '-out',str(cls.ca),'-days','1','-subj','/CN=replica.local',
                        '-addext','subjectAltName=IP:127.0.0.1'],check=True,capture_output=True)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(certfile=str(cls.ca),keyfile=str(key))
        cls.server = HTTPServer(('127.0.0.1',0),Handler)
        cls.server.socket = context.wrap_socket(cls.server.socket,server_side=True)
        cls.url = f'https://127.0.0.1:{cls.server.server_port}'
        thread = threading.Thread(target=cls.server.serve_forever,daemon=True)
        thread.start()
        cls.addClassCleanup(cls.server.server_close)
        cls.addClassCleanup(thread.join)
        cls.addClassCleanup(cls.server.shutdown)

    def setUp(self):
        self.server.operations = []
        self.server.failures = {}
        item = dict(id=FLIGHT,name='Вечер',note='',revision=1,created_at=DATE)
        self.server.objects = {
            '/api/files': [fake_file(KEY,'../sample.jpg','media',PICTURE),
                           fake_file(ZIP,'sample.zip','firmware',ARCHIVE)],
            '/api/files/'+KEY:PICTURE,
            '/api/files/'+ZIP:ARCHIVE,
            '/api/routes':[dict(id=ROUTE,name='Река',created_at=DATE,points=[])],
            '/api/flights':[dict(item,row_bytes=150)],
            '/api/flights/'+FLIGHT:dict(item,rows=[[1,2,3]])
        }
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)/'archive'
        self.client = replica.Client(self.url,self.ca)
        self.assertTrue(self.client.context.check_hostname)
        self.assertEqual(self.client.context.verify_mode,ssl.CERT_REQUIRED)
        self.assertEqual(self.client.login(USER,PASSWORD),OWNER)
        self.addCleanup(self.client.logout)
        simulated_space = patch.object(replica,'free_space',return_value=1024**3)
        simulated_space.start()
        self.addCleanup(simulated_space.stop)
        self.output = io.StringIO()
        for redirect in (redirect_stderr,redirect_stdout):
            quiet = redirect(self.output)
            quiet.__enter__()
            self.addCleanup(quiet.__exit__,None,None,None)

    def run_copy(self,*extra,owner=OWNER):
        args = replica.arguments([self.url,str(self.base),'--ca',str(self.ca),*extra])
        return replica.run(self.client,owner,args)

    def test_plan_is_read_only(self):
        self.assertEqual(self.run_copy(),0)
        self.assertIn(str(len(PICTURE)+len(ARCHIVE))+' байт',self.output.getvalue())
        self.assertIn(FLIGHT,self.output.getvalue())
        self.assertFalse(self.base.exists())
        self.assertEqual(self.server.operations,[('POST','/api/login'),('GET','/api/flights'),
                                                 ('GET','/api/routes'),('GET','/api/files')])

    def test_full_archive_check_and_repeat(self):
        self.assertEqual(self.run_copy('--apply','--verify'),0)
        calls = list(self.server.operations)
        self.assertEqual(len(list(self.base.rglob('*.jpg'))),1)
        self.assertFalse((self.base/'sample.jpg').exists())
        self.assertEqual(next(self.base.rglob('*.jpg')).read_bytes(),PICTURE)
        self.assertEqual(next(self.base.rglob('*.zip')).read_bytes(),ARCHIVE)
        receipt = json.loads(next(self.base.glob('*/reports/*.json')).read_text())
        self.assertEqual(len(receipt['entries']),4)
        self.assertEqual(receipt['check'],'verified')
        self.assertEqual(receipt['pending'],0)
        self.assertEqual(self.run_copy('--apply','--verify'),0)
        for path in ['/api/files/'+KEY,'/api/files/'+ZIP,'/api/flights/'+FLIGHT]:
            self.assertEqual(self.server.operations.count(('GET',path)),1)
        self.client.logout()
        self.assertIsNone(self.client.token)
        self.assertEqual([path for method,path in self.server.operations if method=='POST'],
                         ['/api/login','/api/logout'])
        self.assertEqual(calls[0],('POST','/api/login'))
        for path in self.base.rglob('*'):
            if path.is_file():
                for forbidden in (USER,PASSWORD,TOKEN):
                    self.assertNotIn(forbidden.encode(),path.read_bytes())
                    self.assertNotIn(forbidden,self.output.getvalue())

    def test_local_edit_server_deletion_new_revision(self):
        self.run_copy('--apply')
        original = next(self.base.rglob('*.jpg'))
        original.write_bytes(b'my local version')
        self.server.objects['/api/flights'][0]['revision']=2
        self.server.objects['/api/flights/'+FLIGHT]['revision']=2
        self.run_copy('--apply')
        self.assertEqual(original.read_bytes(),b'my local version')
        self.assertEqual(next(self.base.rglob('server-*.jpg')).read_bytes(),PICTURE)
        self.assertEqual(len(list(self.base.glob('*/flights/*.json'))),2)
        self.server.objects['/api/files']=[]
        self.assertEqual(self.run_copy('--apply','--verify'),2)
        self.assertIn('Остался локально',self.output.getvalue())
        self.assertEqual(original.read_bytes(),b'my local version')
        self.assertEqual(len(list(self.base.rglob('*.jpg'))),2)

    def deleted(self, *keys, since=0):
        now = datetime.now(timezone.utc).isoformat()
        data = dict(reset=False,revision=since+len(keys),items=[],removed=[
            dict(id=key, revision=i+since+1, removed_at=now) for i,key in enumerate(keys)])
        self.server.objects[f'/api/files/changes?since={since}'] = data
        self.server.objects['/api/files'] = [f for f in self.server.objects['/api/files'] if f['id'] not in keys]
        return data

    def removal_code(self,*filters):
        self.assertEqual(self.run_copy('--review-removed',*filters),0)
        last = self.output.getvalue().splitlines()[-1]
        self.assertIn('--apply --trash-removed ',last)
        return last.split()[-1]

    def test_trash_is_separate_and_owner_scoped(self):
        self.run_copy('--apply','--only','media','firmware')
        second = str(uuid4())
        self.run_copy('--apply','--only','media',owner=second)
        data = self.deleted(KEY,ZIP,since=9)
        filters = ['--only','media','--since','9']
        self.assertEqual(self.run_copy('--apply','--only','media'),0)
        snapshot = {f:f.read_bytes() for f in self.base.rglob('*') if f.is_file()}
        code = self.removal_code(*filters)
        self.assertEqual({f:f.read_bytes() for f in self.base.rglob('*') if f.is_file()},snapshot)
        with self.assertRaisesRegex(replica.Problem,'код'):
            self.run_copy('--apply','--trash-removed',code,*filters,owner=second)
        data['revision'] += 1
        with self.assertRaisesRegex(replica.Problem,'План изменился'):
            self.run_copy('--apply','--trash-removed',code,*filters)
        self.assertFalse(list(self.base.glob('*/trash')))
        code = self.removal_code(*filters)
        self.assertEqual(self.run_copy('--apply','--trash-removed',code,*filters),0)
        self.assertEqual(len(list(self.base.glob('*/media/*.jpg'))),1)
        self.assertEqual(len(list(self.base.glob('*/firmware/*.zip'))),1)
        self.assertEqual(next(self.base.glob('*/trash/*/media/*.jpg')).read_bytes(),PICTURE)
        self.assertEqual(self.run_copy('--apply','--trash-removed',code,*filters),2)
        self.assertEqual(self.run_copy('--review-removed','--since','9','--exclude',ZIP),0)
        self.assertNotIn('DELETE',[op[0] for op in self.server.operations])

    def test_local_edit_and_untracked_copy_survive(self):
        self.run_copy('--apply','--only','media')
        edited = next(self.base.glob('*/media/*.jpg'))
        edited.write_bytes(b'local')
        self.run_copy('--apply','--only','media')
        server = next(self.base.glob('*/media/server-*.jpg'))
        other = server.with_name(KEY+'-'+replica.digest(b'untracked')+'.jpg')
        other.write_bytes(b'untracked')
        self.deleted(KEY)
        code = self.removal_code()
        self.assertEqual(self.run_copy('--apply','--trash-removed',code),0)
        self.assertEqual(edited.read_bytes(),b'local')
        self.assertEqual(other.read_bytes(),b'untracked')
        self.assertFalse(server.exists())
        self.assertEqual(next(self.base.glob('*/trash/*/media/server-*.jpg')).read_bytes(),PICTURE)

    def test_missing_or_partial_history_never_moves_files(self):
        self.run_copy('--apply','--only','media')
        source = next(self.base.glob('*/media/*.jpg'))
        data = self.deleted(KEY)
        code = self.removal_code()
        path = '/api/files/changes?since=0'
        del self.server.objects[path]
        self.assertEqual(self.run_copy('--apply','--trash-removed',code),2)
        self.server.objects[path] = dict(reset=False,revision=1,removed=[],items=[])
        self.assertEqual(self.run_copy('--apply','--trash-removed',code),2)
        expired = (datetime.now(timezone.utc)-timedelta(days=31)).isoformat()
        for changes in [dict(reset=True),dict(revision=0),dict(revision=2001),dict(items=None),
                        dict(revision=2,removed=data['removed']*2),
                        dict(revision=2,removed=data['removed']+[dict(data['removed'][0],id=ZIP)]),
                        dict(removed=[dict(data['removed'][0],removed_at=expired)])]:
            self.server.objects[path] = dict(data,**changes)
            with self.assertRaises(replica.Problem):
                self.run_copy('--apply','--trash-removed',code)
        self.server.objects[path] = data
        self.server.objects['/api/files'] = [fake_file(KEY,'again.jpg','media',PICTURE)]
        self.assertEqual(self.run_copy('--apply','--trash-removed',code),2)
        self.assertEqual(source.read_bytes(),PICTURE)
        self.assertFalse(list(self.base.glob('*/trash')))

    def test_removal_respects_edits_pause_and_directory_links(self):
        self.run_copy('--apply','--only','firmware')
        archive = next(self.base.glob('*/firmware/*.zip'))
        self.deleted(ZIP)
        code = self.removal_code()
        archive.write_bytes(b'local')
        self.assertEqual(self.run_copy('--apply','--trash-removed',code),2)
        self.assertEqual(archive.read_bytes(),b'local')
        archive.write_bytes(ARCHIVE)
        pause = self.base/'.pause'
        pause.touch()
        self.assertEqual(self.run_copy('--apply','--trash-removed',code),2)
        pause.unlink()
        elsewhere = self.base/'elsewhere'
        elsewhere.mkdir()
        (archive.parent.parent/'trash').symlink_to(elsewhere,target_is_directory=True)
        with self.assertRaises(replica.Problem):
            self.run_copy('--apply','--trash-removed',code)
        self.assertEqual(archive.read_bytes(),ARCHIVE)
        self.assertFalse(list(elsewhere.iterdir()))

    def test_confirmation_flags_are_explicit(self):
        for args in [('--apply','--review-removed'),('--trash-removed','a'*16),('--apply','--trash-removed',''),
                     ('--since','0'), ('--review-removed','--only','flights')]:
            with self.assertRaises(SystemExit):
                self.run_copy(*args)
        self.assertFalse(self.base.exists())

    def test_conflicts_never_overwrite(self):
        self.run_copy('--apply','--only','media')
        original = next(self.base.rglob('*.jpg'))
        other = original.with_name('server-'+original.name)
        original.write_bytes(b'edited')
        other.write_bytes(b'second edit')
        self.assertEqual(self.run_copy('--apply','--only','media'),2)
        self.assertEqual((original.read_bytes(),other.read_bytes()),(b'edited',b'second edit'))

    def test_pause_resume_filter_and_first(self):
        self.assertEqual(self.run_copy('--apply','--only','media','firmware','--batch','1','--order','smallest'),0)
        self.assertEqual(len(list(self.base.rglob('*.zip'))),1)
        self.assertFalse(list(self.base.rglob('*.jpg')))
        flag=self.base/'.pause'
        flag.touch()
        self.run_copy('--apply')
        self.assertFalse(list(self.base.rglob('*.jpg')))
        flag.unlink()
        self.run_copy('--apply','--batch','1','--first',KEY,'--exclude',ROUTE)
        self.assertTrue(list(self.base.rglob('*.jpg')))
        self.assertFalse(list(self.base.glob('*/routes/*.json')))
        self.assertEqual(self.server.operations.count(('GET','/api/files/'+ZIP)),1)
        self.run_copy('--apply','--only','flights')
        self.assertTrue(list(self.base.glob('*/flights/*.json')))

    def test_retry_delays_and_non_retryable(self):
        url = '/api/files/'+KEY
        self.server.failures[url]=[429,502,503]
        with patch.object(replica.time,'sleep') as wait:
            self.assertEqual(self.run_copy('--apply','--only','media'),0)
            self.assertEqual([call.args[0] for call in wait.call_args_list],[1,2,4])
        self.server.failures['/api/files']=[403]
        with patch.object(replica.time,'sleep') as wait,self.assertRaises(replica.Problem):
            self.run_copy('--only','media')
        wait.assert_not_called()

    def test_expiry_next_login(self):
        self.server.failures['/api/files/'+KEY]=[401]
        with self.assertRaises(replica.Expired):
            self.run_copy('--apply','--only','firmware','media','--first',ZIP)
        self.client.logout()
        self.assertEqual(self.client.login(USER,PASSWORD),OWNER)
        self.run_copy('--apply','--only','firmware','media')
        self.assertEqual(self.server.operations.count(('GET','/api/files/'+ZIP)),1)
        self.assertTrue(list(self.base.rglob('*.jpg')))

    def test_tamper_and_revision_change(self):
        self.server.objects['/api/files/'+KEY]=b'X'*len(PICTURE)
        self.server.objects['/api/flights/'+FLIGHT]['revision']=4
        self.assertEqual(self.run_copy('--apply','--verify','--only','media','flights'),2)
        self.assertFalse(list(self.base.rglob('*.jpg')))
        self.assertFalse(list(self.base.rglob('*.json')))
        self.assertFalse(list(self.base.rglob('.incoming-*')))
        self.assertIn(KEY,self.output.getvalue())
        self.assertIn(FLIGHT,self.output.getvalue())

    def test_bad_ids_and_redirect(self):
        self.server.objects['/api/files'][0]['id']='../../some_file'
        with self.assertRaises(replica.Problem):
            self.run_copy('--apply')
        self.assertFalse(self.base.exists())
        self.server.failures['/api/files']=[302]
        with self.assertRaisesRegex(replica.Problem,'302'):
            self.run_copy('--apply','--only','media')
        with self.assertRaises(replica.Problem):
            self.client.request('/files',None,{})

    def test_free_space(self):
        with patch.object(replica,'free_space',return_value=1),self.assertRaises(replica.Problem):
            self.run_copy('--apply')
        self.assertIn('не хватает места',self.output.getvalue())
        self.assertNotIn(('GET','/api/files/'+KEY),self.server.operations)

    def test_video_disk_full_mid_write(self):
        # The free-space preflight succeeds. A real first block reaches disk before
        # the simulated filesystem error. No sparse or large fixtures are needed.
        video = b'\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom'
        self.server.objects['/api/files'][0] = fake_file(KEY,'clip.mp4','media',video)
        self.server.objects['/api/files/'+KEY] = video
        partial = []
        archive_dir = self.base

        class FullDisk(io.FileIO):
            def write(self, data):
                if self.tell():
                    temp = next(archive_dir.rglob('.incoming-*'))
                    partial.append(temp.read_bytes())
                    raise OSError(errno.ENOSPC, 'injected disk full')
                return super().write(data)

        with patch.object(replica,'BLOCK',8), patch.object(replica.os,'fdopen',FullDisk), \
                self.assertRaisesRegex(replica.Problem,'закончилось место'):
            self.run_copy('--apply','--only','media','firmware','--first',KEY)
        self.assertEqual(partial,[video[:8]])
        self.assertFalse(list(self.base.rglob('.incoming-*')))
        self.assertFalse(list(self.base.rglob('*.mp4')))
        self.assertFalse(list(self.base.rglob('*.json')))
        self.assertEqual(self.server.operations.count(('GET','/api/files/'+KEY)),1)
        self.assertNotIn(('GET','/api/files/'+ZIP),self.server.operations)

        self.assertEqual(self.run_copy('--apply','--only','media','--verify'),0)
        self.assertEqual(next(self.base.rglob('*.mp4')).read_bytes(),video)

    def test_disk_full_on_flush_keeps_local_file(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            target = root/'clip.mp4'
            target.write_bytes(b'edited')
            error = OSError(errno.ENOSPC,'injected delayed allocation failure')
            with patch.object(replica.os,'fsync',side_effect=error), self.assertRaises(OSError):
                replica.claim(root,target,[b'movie'],replica.digest(b'movie'),5)
            self.assertEqual(list(root.iterdir()),[target])
            self.assertEqual(target.read_bytes(),b'edited')

    def test_account_isolation(self):
        self.run_copy('--apply','--only','media')
        self.run_copy('--apply','--only','media',owner=str(uuid4()))
        self.assertEqual(len(list(self.base.rglob('*.jpg'))),2)
        self.assertEqual(len(list(self.base.iterdir())),2)

    def test_wrong_tls_identity(self):
        other = replica.Client(self.url.replace('127.0.0.1','localhost'),self.ca)
        with self.assertRaisesRegex(replica.Problem,'сертификат'):
            other.login(USER,PASSWORD)


class Offline(unittest.TestCase):
    def test_trash_publication_failure_preserves_both(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            original, destination = root/'sample',root/'other'
            original.write_bytes(PICTURE)
            destination.write_bytes(b'existing')
            with self.assertRaises(FileExistsError):
                replica.trash_file(root,original,destination,replica.digest(PICTURE))
            self.assertEqual(original.read_bytes(),PICTURE)
            self.assertEqual(destination.read_bytes(),b'existing')

    def test_change_while_linking_keeps_live_file(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            original, destination = root/'source',root/'trash'/'copy'
            original.write_bytes(PICTURE)
            link = replica.os.link

            def simultaneous_save(source,target,**options):
                link(source,target,**options)
                replacement = root/'new'
                replacement.write_bytes(b'editor changes')
                replacement.replace(source)

            with patch.object(replica.os,'link',simultaneous_save), self.assertRaises(replica.Problem):
                replica.trash_file(root,original,destination,replica.digest(PICTURE))
            self.assertEqual(original.read_bytes(),b'editor changes')
            self.assertEqual(destination.read_bytes(),PICTURE)

    def test_unsafe_origins(self):
        for value in ('http://server','https://a:b@server','https://host/path','https://host?q=1'):
            with self.assertRaises(replica.Problem):
                replica.Client(value,Path('absent'))

    def test_symlink_is_refused(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp).resolve()
            target=root/'outside'
            target.mkdir()
            (root/'media').symlink_to(target,target_is_directory=True)
            with self.assertRaises(replica.Problem):
                replica.claim(root,root/'media'/'f',[b'abc'],replica.digest(b'abc'),3)
            self.assertFalse(list(target.iterdir()))

    def test_rate(self):
        with patch.object(replica.time,'sleep') as wait, \
                patch.object(replica.time,'monotonic',side_effect=[0,0,1]):
            self.assertEqual(list(replica.throttle([b'ab',b'c'],2)),[b'ab',b'c'])
        self.assertEqual([x.args[0] for x in wait.call_args_list],[1,.5])

    def test_schedule(self):
        self.assertEqual(replica.when('1970-01-01T05:01:00+05:00'),60)
        with self.assertRaises(ValueError):
            replica.when('2026-05-06T12:12:00')

