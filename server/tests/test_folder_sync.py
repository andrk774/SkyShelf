"""Local TLS pair covering preview, deliberate sends, receive-only originals and retry."""
from contextlib import redirect_stdout
from http.server import HTTPServer
import io
import json
from pathlib import Path
import shutil
import ssl
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch
from uuid import uuid4

from server import replica, folder_sync as sync
from server.tests import test_replica as fixture


class ExchangeHandler(fixture.Handler):
    def do_POST(self):
        if self.path in ('/api/login','/api/logout'):
            return super().do_POST()
        self.server.operations.append(('POST',self.path))
        if self.headers.get('Authorization')!='Bearer '+fixture.TOKEN:
            return self.send({},401)
        payload=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        obj=self.server.objects
        space=self.headers.get('X-Sky-Workspace')
        if self.path=='/api/uploads':
            self.server.meta=dict(payload,id=str(uuid4()),workspace=space)
            # The first 3 bytes were uploaded in a previous session.
            return self.send(dict(id=fixture.KEY,received=3,size=payload['size'],chunk=3))
        if self.path=='/api/routes':
            entry=dict(payload,id=str(uuid4()),workspace=space)
            obj[self.path].append(entry)
            return self.send(entry)
        if self.path=='/api/flights':
            entry=dict(payload,id=fixture.FLIGHT,workspace=space,revision=1)
            obj[self.path+'/'+fixture.FLIGHT]=entry
            obj[self.path]=[dict(entry,row_bytes=45)]
            self.server.zone=self.headers.get('X-Sky-Time-Zone')
            return self.send(entry)
        self.send({},404)

    def do_PUT(self):
        self.server.operations.append(('PUT',self.path))
        if self.path!='/api/uploads/'+fixture.KEY+'?offset='+str(len(self.server.partial)):
            return self.send({},409)
        self.server.partial+=self.rfile.read(int(self.headers['Content-Length']))
        pos=len(self.server.partial)
        meta=self.server.meta
        if pos<meta['size']:
            return self.send(dict(received=pos))
        if replica.digest(self.server.partial)!=meta['sha256']:
            return self.send({},422)
        self.server.objects['/api/files'].append(meta)
        self.server.objects['/api/files/'+meta['id']]=self.server.partial
        self.send(dict(file=meta,received=pos))


@unittest.skipUnless(shutil.which('openssl'),'Для тестового сертификата нужен openssl')
class Folders(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp=tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.ca=Path(temp.name)/'ca.crt'
        key=Path(temp.name)/'local.pem'
        subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-keyout',str(key),
                        '-out',str(cls.ca),'-days','1','-subj','/CN=exchange.local',
                        '-addext','subjectAltName=IP:127.0.0.1'],check=True,capture_output=True)
        context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(certfile=str(cls.ca),keyfile=str(key))
        cls.server=HTTPServer(('127.0.0.1',0),ExchangeHandler)
        cls.server.socket=context.wrap_socket(cls.server.socket,server_side=True)
        cls.url=f'https://127.0.0.1:{cls.server.server_port}'
        thread=threading.Thread(target=cls.server.serve_forever,daemon=True)
        thread.start()
        cls.addClassCleanup(cls.server.server_close)
        cls.addClassCleanup(thread.join)
        cls.addClassCleanup(cls.server.shutdown)

    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name)/'sync'
        self.server.operations=[]
        self.server.failures={}
        self.server.objects={
            '/api/workspaces':['family','work'],
            '/api/routes':[],
            '/api/flights':[],
            '/api/files':[fixture.fake_file(fixture.KEY,'source.jpg','media',fixture.PICTURE)],
            '/api/files/'+fixture.KEY:fixture.PICTURE
        }
        self.server.partial=b'abc'
        self.base=self.root/replica.digest((self.url+'/'+fixture.OWNER).encode())[:24]/'family'
        self.enterContext(patch.object(replica,'free_space',return_value=1024**3))
        self.enterContext(redirect_stdout(io.StringIO()))

    def exchange(self,*extra):
        args=sync.arguments([self.url,str(self.root),'--ca',str(self.ca),*extra])
        api=sync.Exchange(args)
        try:
            owner=api.login(fixture.USER,fixture.PASSWORD)
            self.assertEqual(sync.run(api,owner,args),0)
        finally:
            api.logout()

    def test_both_and_send(self):
        options=['--media','both','--routes','send','--flights','both','--zone','Europe/Paris']
        self.exchange(*options)
        self.assertFalse(self.root.exists())
        self.exchange(*options,'--apply')
        for kind,filename,payload in [
            ('media','new.png',b'abcdefgh'),
            ('flights','flight.json',replica.canonical(dict(name='Log',rows=[[1,2,3,4,5,6,7,8,9,10]]))),
            ('routes','route.json',replica.canonical(dict(name='Test',points=[dict(lat=1,lon=2),dict(lat=3,lon=4)])))
        ]:
            (self.base/kind/'outbox'/filename).write_bytes(payload)
        self.exchange(*options)
        self.assertFalse(self.server.objects['/api/routes'])
        self.assertEqual(len(self.server.objects['/api/files']),1)
        self.exchange(*options,'--apply')
        self.assertEqual(self.server.zone,'Europe/Paris')
        self.assertEqual(self.server.partial,b'abcdefgh')
        self.assertEqual(len(list((self.base/'media').glob('*.png'))),1)
        self.assertEqual(len(list((self.base/'flights').glob('*.json'))),1)
        self.assertFalse(list((self.base/'routes').glob('*.json')))
        self.exchange(*options,'--apply')
        self.assertEqual(len(self.server.objects['/api/routes']),1)
        self.assertEqual(len(self.server.objects['/api/files']),2)
        self.assertEqual(len([r for r in self.server.operations if r[0]=='PUT']),2)

    def test_receive_never_sends(self):
        box=self.base/'media'/'outbox'
        box.mkdir(parents=True)
        (box/'secret.jpg').write_bytes(b'local')
        self.exchange('--media','receive','--apply')
        self.assertEqual(next((self.base/'media').glob('*.jpg')).read_bytes(),fixture.PICTURE)
        self.assertTrue(all(method=='GET' or url in ('/api/login','/api/logout') for method,url in self.server.operations))
        self.assertFalse((self.base/'routes').exists())

    def test_link_rejected(self):
        box=self.base/'media'/'outbox'
        box.mkdir(parents=True)
        private=self.root/'private.jpg'
        private.write_bytes(b'secret')
        try:
            (box/'link.jpg').symlink_to(private)
        except OSError:
            self.skipTest('Платформа запрещает тестовые ссылки')
        with self.assertRaises(replica.Problem):
            self.exchange('--media','send','--apply')
        self.assertNotIn(('POST','/api/uploads'),self.server.operations)

    def test_archive_workspace(self):
        self.exchange('--media','receive','--apply','--workspace','work')
        self.assertFalse(self.root.exists())
        self.exchange('--media','receive','--apply')
        self.assertTrue(self.base.exists())

    def test_old_hub_blocks_work_before_any_send(self):
        del self.server.objects['/api/workspaces']
        with self.assertRaises(replica.Problem):
            self.exchange('--media','both','--workspace','work','--apply')
        self.assertFalse(self.root.exists())
        self.assertNotIn(('POST','/api/uploads'),self.server.operations)
