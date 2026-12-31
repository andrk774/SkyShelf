"""Run against a new, empty test instance. Never connect to a production database."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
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
with connect(url.replace('http','ws',1)+'/api/events', ssl=context, proxy=None, open_timeout=6) as ws:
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
