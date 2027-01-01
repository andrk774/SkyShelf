"""Run against a new, empty test instance. Never connect to a production database."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
from base64 import b64encode
import json
import os
import secrets
import ssl
import subprocess
from urllib.parse import urlparse

import httpx
from websockets.sync.client import connect
from websockets.exceptions import ConnectionClosed

url = os.environ.get('SKY_TEST_URL','http://127.0.0.1:18959')
assert urlparse(url).hostname in ('localhost','127.0.0.1')
base = url+'/api/'
secret = os.environ['SKY_BOOTSTRAP']
pwd = secrets.token_urlsafe(18)
secure = urlparse(url).scheme == 'https'
context = ssl.create_default_context(cafile='SkyShelf-CA.crt') if secure else None
client = httpx.Client(base_url=base,timeout=15,trust_env=False,verify=context or True)
for path in ('/', '/static/panel.js', '/static/planner.js', '/core.js', '/drone.svg'):
    response = client.get(url+path)
    assert response.status_code == 200 and response.content, path
assert client.get(url+'/health').json()['ok']


def post(path, body, expected=200, token=None):
    result=client.post(path,json=body,headers=auth(token))
    if result.status_code!=expected:
        raise AssertionError(f'{path}: {result.status_code}, expected {expected}')
    return result.json()


def auth(token):
    return {'Authorization':'Bearer '+token} if token else {}


def get(path,token):
    result=client.get(path,headers=auth(token))
    result.raise_for_status()
    return result.json()


def upload(token,name,data,kind='media',expected=200):
    result=client.post('files?kind='+kind,files={'file':(name,data)},headers=auth(token))
    assert result.status_code==expected,(name,result.status_code)
    return result.json()


owner={'username':'SkyAdmin','password':pwd,'device':'Panel'}
post('register',dict(owner,invite='not-an-invite'),403)
a=post('register',dict(owner,invite=secret))
assert a['user']['admin']
a=a['token']
post('register',dict(owner,invite=secret),403)
guest={'username':'pilot','password':pwd,'device':'Phone'}
invite=post('invites',{},token=a)['invite']
b=post('register',dict(guest,invite=invite))['token']
post('register',dict(guest,invite=invite),403)
post('invites',{},403,b)
post('login',dict(guest,password=pwd+'x'),401)
other=post('login',dict(guest,device='Tablet'))['token']
assert len(get('sessions',b))==2
assert len(get('users',a))==2
assert client.get('flights').status_code==401
assert 'private' not in client.post('login',json=dict(guest,password='private')).text
print('OK · bootstrap, invitation, access, two devices',flush=True)

rows=[[1700000000000,51.5,0.00000001,2,2,94,12.3,32,14,-90],
      [1700000010000,51.501,0.00000001,18.2,3.4,87,12,33.5,16,0]]
flight={'name':'Вечерний вылет','rows':rows}
for bad in [[rows[0],rows[0]],[[1,0,0]+[None]*7],[[1,1,2,0,0,101,None,None,None,None]],[[2,None,5]+[None]*7],[[1]]]:
    post('flights',dict(flight,rows=bad),422,b)
correct=subprocess.check_output(['node','-e',
    'process.stdout.write(require("./app/src/main/assets/core.js").csv('+json.dumps(rows)+'))'])
events=url.replace('http','ws',1)+'/api/events'
ticket=post('socket-ticket',{},token=b)
assert client.get('me',headers=auth(ticket['ticket'])).status_code==401
with connect(events,ssl=context,proxy=None,open_timeout=6) as stream:
    stream.send(json.dumps(ticket))
    assert json.loads(stream.recv(6))['type']=='ready'
    with connect(events,ssl=context,proxy=None,open_timeout=6) as second:
        second.send(json.dumps(ticket))
        try:
            second.recv(6)
            raise AssertionError('reused WSS ticket')
        except ConnectionClosed as closed:
            assert closed.rcvd.code==4401
with connect(events, ssl=context, proxy=None, open_timeout=6) as ws:
    ws.send(json.dumps({'token':b}))
    assert json.loads(ws.recv(5))['type']=='ready'
    with ThreadPoolExecutor(max_workers=2) as pool:
        saved=list(pool.map(lambda k:post('flights',flight,token=k),[b,other]))
    assert saved[0]==saved[1]
    summary=saved[0]
    assert summary['id']==hashlib.sha256(correct).hexdigest()
    assert 111<summary['distance_m']<112 and summary['min_voltage']==12 and summary['max_temp']==33.5
    assert json.loads(ws.recv(6))=={'type':'changed','resource':'flights'}
    key='flights/'+summary['id']
    assert get(key,other)['rows']==rows and len(get('flights',b))==1
    assert get('flights',a)==[] and client.get(key,headers=auth(a)).status_code==404
    assert client.delete(key,headers=auth(a)).status_code==404
    r=post('routes',dict(name='Маршрут',points=[{'lat':51.5,'lon':-0.1},{'lat':51.51,'lon':0}]),token=b)
    assert get('routes',other)==[r] and get('routes',a)==[]
    assert client.delete('routes/'+r['id'],headers=auth(a)).status_code==404
    assert json.loads(ws.recv(6))['resource']=='routes'
    print('OK · logs, concurrent sync, GPX inputs, GPS, battery, routes, WebSocket',flush=True)
    payload=bytes(range(256))*5000
    f=upload(b,'Проверка.mp4',payload)
    assert upload(other,'same.mp4',payload)['id']==f['id']
    assert f['sha256']==hashlib.sha256(payload).hexdigest()
    ref='files/'+f['id']
    assert client.get(ref,headers=auth(other)).content==payload
    assert client.get(ref,headers=auth(a)).status_code==404
    assert client.delete(ref,headers=auth(a)).status_code==404
    assert json.loads(ws.recv(6))['resource']=='files'
    frame=b'\xff\xd8\xff'+b'example preview'+b'\xff\xd9'
    jpeg=dict(jpeg=b64encode(frame).decode())
    post(ref+'/poster',dict(jpeg='broken'),422,b)
    post(ref+'/poster',jpeg,404,a)
    assert post(ref+'/poster',jpeg,token=b)['size']==len(frame)
    assert client.get(ref+'/poster',headers=auth(other)).content==frame
    assert client.get(ref+'/poster',headers=auth(a)).status_code==404
    assert client.get(ref,headers=auth(b)).content==payload
    upload(b,'firmware.bin',b'example','firmware')
    upload(b,'test.bin',b'bad',expected=415)
    upload(b,'test.jpg',b'',expected=413)
    upload(b,'../other.png',b'test',expected=422)
    assert len(get('files',b))==2 and get('files',a)==[]
    print('OK · chunked storage, SHA-256, account isolation, validation',flush=True)
    sid=next(s['id'] for s in get('sessions',other) if not s['current'])
    assert client.delete('sessions/'+sid,headers=auth(a)).status_code==404
    assert client.delete('sessions/'+sid,headers=auth(other)).is_success
    try:
        while True:
            ws.recv(6)
    except ConnectionClosed as closed:
        assert closed.rcvd.code==4401
assert client.get('me',headers=auth(b)).status_code==401
# A name and a public annotation can change. Samples and private notes never follow a share.
fields=dict(name='Уточнение',note='Общая пометка',revision=summary['revision'])
assert post(key+'/edit',fields,token=other)['revision']==2
post(key+'/edit',fields,409,other)
post(key+'/edit',dict(fields,revision=2),409,a)
assert get(key,other)['rows']==rows
post(key+'/observers',dict(username=owner['username'],project='Test',include=['missing']),404,other)
assert get('reports',a)==[]
grant=post(key+'/observers',dict(username=owner['username'],reason='Съёмка',project='Мост'),token=other)
assert grant['count']==1
report=get('reports',a)[0]
assert report['name']==fields['name'] and report['project']=='Мост' and set(report)=={'name','duration_s','distance_m','expires_at','project'}
assert get('reports',other)==[] and get('flights',a)==[]
assert get('observers',other)[0]['reason']=='Съёмка'
assert client.delete(key+'/observers/'+grant['viewer'],headers=auth(other)).is_success
assert not get('reports',a)
assert client.get('operations',headers=auth(other)).status_code==403
diag=get('operations',a)
member=next(u for u in get('users',a) if not u['admin'])
group_url='users/'+member['id']+'/storage'
assert member['storage_group']=='standard'
post(group_url,dict(group='archive'),403,other)
post(group_url,dict(group='admin'),422,a)
assert post(group_url,dict(group='guest'),token=a)['quota']==diag['groups']['guest']
if diag['groups']['guest'] <= len(payload):
    upload(other,'over.mp4',b'not enough',expected=413)
    post('uploads',dict(kind='media',name='over.mp4',size=2,sha256='7'*64),413,other)
assert post(group_url,dict(group='archive'),token=a)['quota']==diag['groups']['archive']
assert post(group_url,dict(group='standard'),token=a)['quota']==diag['groups']['standard']
assert get('preferences',other)=={}
post('preferences',dict(password=pwd),422,other)
post('preferences',{},422,other)
post('preferences',dict(stars=['Mini 3'],imperial=True),token=other)
post('preferences',dict(imperial=False),token=other)
assert get('preferences',other)==dict(stars=['Mini 3'],imperial=False)
assert get('preferences',a)=={}
page1=get('files?limit=1',other)
page2=get('files?limit=1&after='+page1['after'],other)
assert not page2['after'] and page1['items']+page2['items']==get('files',other)
assert client.get('files?limit=1&after='+page1['after'],headers=auth(a)).status_code==409
assert client.get('files?limit=201',headers=auth(a)).status_code==422
print('OK · quotas, pagination and private cursors',flush=True)
assert diag['users']==2 and diag['starts']>=1 and diag['connections']>=1 and diag['schema_version']==2
assert client.get('metrics',headers=auth(other)).status_code==403
metrics=client.get('metrics',headers=auth(a))
assert 'skyshelf_users 2' in metrics.text and owner['username'] not in metrics.text
blob=payload[:600000]
start=dict(kind='media',name='two.mp4',size=len(blob),sha256=hashlib.sha256(blob).hexdigest())
part=post('uploads',start,token=other)
def send_part(part,offset,block,token=other):
    return client.put('uploads/'+part['id']+'?offset='+str(offset),headers=auth(token), content=block)
n=part['chunk']
assert send_part(part,0,blob[:n],a).status_code==404
assert send_part(part,0,blob[:n]).json()['received']==n
assert send_part(part,0,blob[:n]).status_code==409
assert post('uploads',start,token=other)['received']==n
assert len(get('files',other))==2
complete=send_part(part,n,blob[n:]).json()['file']
assert post('uploads',start,token=other)['file']==complete
assert client.get('files/'+complete['id'],headers=auth(other)).content==blob
assert client.delete('files/'+complete['id'],headers=auth(other)).is_success
delta=get('files/changes?since='+str(page1['revision']),other)
assert not delta['reset'] and delta['items']==[] and delta['removed'][0]['id']==complete['id']
assert delta['revision']==page1['revision']+2
assert get('files/changes?since=0',a)==dict(revision=0,reset=False,items=[],removed=[])
assert get('files/changes?since=99999',other)['reset']
assert get('files/changes?since=0',other)['items']==get('files',other)
assert client.get('files/changes?since=-1',headers=auth(other)).status_code==422
print('OK · archive delta, create-then-delete, revision gaps and private tombstones',flush=True)
part=post('uploads',dict(start,size=4),token=other)
assert send_part(part,0,b'fake').status_code==422
assert send_part(part,0,b'fake').status_code==404
assert get('operations',a)['uploads']==0
assert 'flights' not in get('personal',other)
post('personal/export',dict(password=pwd+'x'),403,other)
exported=post('personal/export',dict(password=pwd),token=other)
assert len(exported['flights'])==1 and len(exported['files'])==2
assert exported['flights'][0]['samples']==rows and 'password_hash' not in str(exported)
assert 'digest' not in str(exported['sessions']) and post('personal/export',dict(password=pwd),token=a)['flights']==[]
post('personal/deletion',dict(username=owner['username'],password=pwd),409,a)
post('personal/deletion',dict(username=guest['username'],password=pwd+'x'),403,other)
deletion=post('personal/deletion',dict(username=guest['username'],password=pwd),token=other)
assert get('personal',other)['delete_at']==deletion['delete_at']
assert client.delete('personal/deletion',headers=auth(other)).status_code==204
assert not get('personal',other)['delete_at']
print('OK · isolated personal export, deletion grace period, administrator protected')
print('OK · revisions, owner isolation, expiring reports, revoked grants, resumable uploads')
offer=dict(project='Тест',recipient=owner['username'],flights=[summary['id']],password=pwd)
transfer='handoffs/'+post('handoffs',offer,token=other)['id']
assert get('handoffs',a)[0]['incoming'] and not get('handoffs',other)[0]['incoming']
post(transfer+'/accept',dict(password=pwd),404,other)
assert client.delete(transfer,headers=auth(other)).is_success
post(transfer+'/accept',dict(password=pwd),404,a)
transfer='handoffs/'+post('handoffs',offer,token=other)['id']
post(key+'/edit',dict(fields,revision=2),token=other)
post(transfer+'/accept',dict(password=pwd),409,a)
assert client.delete(transfer,headers=auth(a)).is_success
transfer='handoffs/'+post('handoffs',offer,token=other)['id']
assert post(transfer+'/accept',dict(password=pwd),token=a)['count']==1
assert get('flights',other)==[] and get(key,a)['rows']==rows and get(key,a)['project']=='Тест'
assert get('handoffs',a)==[]
print('OK · both approvals, cancellation and stale transfer refusal',flush=True)
unused=post('invites',{},token=a)
invite_path='invites/'+unused['invite_id']
assert client.get('invites',headers=auth(other)).status_code==403
assert client.patch(invite_path,json={'label':'Команда'},headers=auth(a)).is_success
assert get('invites',a)[-1]['label']=='Команда'
assert 'digest' not in str(get('invites',a))
assert client.delete(invite_path,headers=auth(a)).is_success
assert get('access-log',a)[0]['action']=='Приглашение отозвано'
post('register',dict(guest,invite=unused['invite'],username='OtherGuest'),403)
s='sessions/'+get('sessions',other)[0]['id']
assert client.patch(s,json={'label':'Телефон'},headers=auth(a)).status_code==422
assert client.patch(s,json={'label':'Телефон'},headers=auth(other)).is_success
assert get('sessions',other)[0]['device']=='Телефон'
who=get('me',other)['id']
for active in [False,True]:
    assert client.patch('users/'+who,json={'active':active},headers=auth(a)).is_success
    if not active:
        post('login',guest,401)
assert client.get('me',headers=auth(other)).status_code==401
assert client.patch('users/'+get('me',a)['id'],json={'active':False},headers=auth(a)).status_code==409
post('logout',{},token=a)
assert client.get('me',headers=auth(a)).status_code==401
print('OK · revoke websocket, block, unblock, session invalidation, logout')
