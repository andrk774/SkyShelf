"""Independent PostgreSQL integration tests, never use a configured database."""
import os
from pathlib import Path
import secrets
import tempfile
import unittest
from unittest.mock import patch

try:
    import pgserver
    from fastapi.testclient import TestClient
    from server.main import app
    from server import auth
except ModuleNotFoundError as exc:
    raise unittest.SkipTest('Нужны тестовые зависимости сервера и pgserver') from exc


class HubHistory(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        pg=pgserver.get_server(Path(tmp.name)/'pg',cleanup_mode='stop')
        self.addCleanup(pg.cleanup)
        code=secrets.token_urlsafe(24)
        self.enterContext(patch.dict(os.environ,DATABASE_URL=pg.get_uri(),SKY_BOOTSTRAP=code,
                                     SKY_WEBAUTHN_ORIGIN=''))
        auth.setup()  # TestClient runs the migration again before starting its cleanup task.
        self.client=self.enterContext(TestClient(app,base_url='https://hub.example.test/api/'))
        credentials=dict(username='tester',password=secrets.token_urlsafe(24))
        self.desktop=self.login('register',dict(credentials,invite=code,device='Browser'))
        self.phone=self.login('login',dict(credentials,device='Phone'))
        invite=self.client.post('invites',headers=self.desktop).json()['invite']
        self.stranger=self.login('register',dict(credentials,username='other',invite=invite))
        self.flight=dict(name='Log',rows=[[123,10,10,0,1,99,11,10,4,0]])

    def login(self,path,form):
        result=self.client.post(path,json=form)
        self.assertEqual(result.status_code,200,path)
        return {'authorization':'Bearer '+result.json()['token']}

    def test_versions(self):
        request=self.client
        ident=request.post('flights',json=self.flight,headers=self.phone).json()['id']
        prefix='flights/'+ident
        phone_sid=next(r['id'] for r in request.get('sessions',headers=self.phone).json() if r['current'])
        endpoint='sessions/'+phone_sid+'/zone'
        self.assertEqual(request.patch(endpoint,json={'zone':'Bad/Zone'},headers=self.desktop).status_code,422)
        settings={'zone':'Asia/Yekaterinburg'}
        self.assertEqual(request.patch(endpoint,json=settings,headers=self.stranger).status_code,404)
        self.assertEqual(request.patch(endpoint,json=settings,headers=self.desktop).status_code,200)
        change=dict(name='Updated',note='Latest',revision=1)
        desktop=dict(self.desktop,**{'x-sky-time-zone':'Europe/Paris'})
        response=request.post(prefix+'/edit',json=change,headers=desktop)
        self.assertEqual(response.json().get('revision'),2,response.text)
        for _ in range(2):
            self.assertEqual(request.post(prefix+'/edit',json=dict(change,note='Offline'),headers=self.phone).status_code,409)
        self.assertEqual(request.get(prefix+'/versions',headers=self.stranger).status_code,404)
        history=request.get(prefix+'/versions',headers=self.desktop).json()
        self.assertEqual([(h['conflict'],h['source_zone'],h['device']) for h in history],
                         [(True,settings['zone'],'Phone'),(False,'Europe/Paris','Browser'),(False,None,'Phone')])
        self.assertTrue(all(h['author']=='tester' and h['changed_at'] for h in history))
        self.assertEqual(history[0]['note'],'Offline')
        self.assertEqual(request.get(prefix,headers=self.phone).json()['note'],'Latest')
        self.assertEqual(request.post(prefix+'/edit',json=dict(change,revision=2,note='Offline'),
                                      headers=self.phone).json()['revision'],3)
        self.assertEqual(request.delete(prefix,headers=self.desktop).status_code,200)
        with auth.db() as conn:
            self.assertEqual(conn.execute('SELECT count(*) AS n FROM flight_versions').fetchone()['n'],0)

    def test_workspaces(self):
        request=self.client
        self.assertEqual(request.get('workspaces',headers=self.desktop).json(),['family','work'])
        work=dict(self.desktop,**{'x-sky-workspace':'work'})
        self.assertEqual(request.post('flights',json=self.flight,headers={'x-sky-workspace':'bad',**self.desktop}).status_code,422)
        flight=request.post('flights',json=self.flight,headers=self.phone).json()
        self.assertEqual(flight['workspace'],'family')
        route=request.post('routes',json={'name':'Test','points':[{'lat':45,'lon':7},{'lat':44,'lon':6}]},headers=work).json()
        media=request.post('files?kind=media',files={'file':('a.jpg',b'test')},headers=work).json()
        self.assertEqual([route.get('workspace'),media.get('workspace')],['work','work'])
        for resource,row in [('flights',flight),('routes',route),('files',media)]:
            target='family' if row['workspace']=='work' else 'work'
            move=dict(resource=resource,key=row['id'],source=row['workspace'],target=target)
            self.assertEqual(request.post('workspace',json=move,headers=self.stranger).status_code,409)
            self.assertEqual(request.post('workspace',json=move,headers=self.desktop).status_code,200)
            self.assertEqual(request.post('workspace',json=move,headers=self.desktop).status_code,409)
            self.assertEqual(request.get(resource,headers=self.phone).json()[0]['workspace'],target)
        self.assertEqual(request.get('files/changes?since=1',headers=self.desktop).json()['items'][0]['workspace'],'family')
        self.assertEqual(request.post('flights',json=self.flight,headers=self.phone).json()['workspace'],'work')

    def test_chunk_workspace(self):
        import hashlib
        work=dict(self.desktop,**{'x-sky-workspace':'work'})
        content=b'photos'
        data=dict(name='a.png',kind='media',size=len(content),sha256=hashlib.sha256(content).hexdigest())
        key=self.client.post('uploads',json=data,headers=work).json()['id']
        self.assertEqual(self.client.post('uploads',json=data,headers=self.phone).status_code,409)
        self.assertEqual(self.client.post('uploads',json=data,headers=work).json()['id'],key)
        saved=self.client.put('uploads/'+key+'?offset=0',content=content,headers=work).json()['file']
        self.assertEqual(saved['workspace'],'work')
        self.assertEqual(self.client.get('files/'+saved['id'],headers=self.phone).content,content)
