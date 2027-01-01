"""Private accounts, expiring invitations and revocable device sessions."""
from collections import defaultdict, deque
from hashlib import scrypt, sha256
import os
from pathlib import Path
import secrets
import threading
from time import monotonic
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
import psycopg
from psycopg.rows import dict_row

from .models import Credentials, Registration, State, Model, Name

api = APIRouter()
PUBLIC = 'id, username, admin, active'
AUTH_ERROR = 'Сессия недействительна. Войдите снова.'
_guard = threading.Lock()
_attempts = defaultdict(deque)
_login_slots = threading.BoundedSemaphore(3)


def db():
    return psycopg.connect(os.getenv('DATABASE_URL', ''), row_factory=dict_row, connect_timeout=5)


def setup():
    if len(os.environ.get('SKY_BOOTSTRAP','')) < 24:
        raise RuntimeError('Set SKY_BOOTSTRAP to a random secret of at least 24 characters')
    with db() as conn:
        conn.execute('SELECT pg_advisory_xact_lock(901032)')
        conn.execute(Path(__file__).with_name('schema.sql').read_text(encoding='utf-8'))
        conn.execute('DELETE FROM sessions WHERE expires_at <= now()')
        conn.execute('DELETE FROM invitations WHERE expires_at <= now()')


def digest(value):
    return sha256(value.encode()).hexdigest()


def password_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    with _login_slots:
        key = scrypt(password.encode(), salt=bytes.fromhex(salt), n=32768, r=8, p=2, dklen=32, maxmem=64<<20)
    return salt + '.' + key.hex()


def limit(request):
    now = monotonic()
    address = request.client.host if request.client else 'local'
    with _guard:
        if len(_attempts) > 1000:
            for key in list(_attempts):
                if _attempts[key][-1] <= now-60:
                    del _attempts[key]
        attempts = _attempts[address]
        while attempts and attempts[0] <= now-60:
            attempts.popleft()
        if len(attempts) >= 24:
            raise HTTPException(429,'Слишком много попыток. Повторите через минуту.')
        attempts.append(now)


def lookup(conn, token):
    if not token or len(token)>128:
        return None
    return conn.execute('''SELECT a.id,a.username,a.admin,a.active,s.id AS sid,
                                  a.flights,a.routes,a.files,a.users,a.device_events,a.delete_at
                             FROM accounts a JOIN sessions s ON a.id=s.owner
                            WHERE s.digest=%s AND s.expires_at>now() AND a.active''',
                        (digest(token),)).fetchone()


def current(request: Request):
    scheme, _, token = request.headers.get('Authorization','').partition(' ')
    if scheme.lower() != 'bearer' or not token:
        raise HTTPException(401,AUTH_ERROR)
    with db() as conn:
        user = lookup(conn, token)
    if not user:
        raise HTTPException(401,AUTH_ERROR)
    return user


async def access_confirmation(request: Request, user=Depends(current)):
    from fastapi.concurrency import run_in_threadpool
    from .passkeys import confirm_access, site
    if site():
        await run_in_threadpool(confirm_access, request, user, await request.body())


def administrator(user=Depends(current)):
    if not user['admin']:
        raise HTTPException(403,'Доступно администратору')
    return user


def session(conn, user, device):
    token = secrets.token_urlsafe(32)
    conn.execute('DELETE FROM sessions WHERE expires_at<=now() AND owner=%s',(user['id'],))
    new_device=not conn.execute('SELECT 1 FROM sessions WHERE owner=%s AND device=%s LIMIT 1',
                                (user['id'],device)).fetchone()
    conn.execute('INSERT INTO sessions(owner,digest,device,new_device) VALUES (%s,%s,%s,%s)',
                 (user['id'],digest(token),device,new_device))
    if new_device:
        conn.execute('UPDATE accounts SET device_events=device_events+1 WHERE id=%s',(user['id'],))
    return dict(token=token, user=public(user), socket_tickets=True)


@api.post('/socket-ticket')
def socket_ticket(user=Depends(current)):
    ticket=secrets.token_urlsafe(32)
    with db() as conn:
        conn.execute("""INSERT INTO socket_tickets(sid,digest) VALUES(%s,%s)
            ON CONFLICT(sid) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at""",
            (user['sid'],digest(ticket)))
    return {'ticket':ticket}


def public(user):
    return {k:user[k] for k in ('id','username','admin','active')}


@api.post('/register')
def register(body: Registration, request: Request):
    limit(request)
    with db() as conn:
        conn.execute('SELECT pg_advisory_xact_lock(901033)')
        first = not conn.execute('SELECT 1 FROM accounts LIMIT 1').fetchone()
        if first:
            valid = secrets.compare_digest(digest(body.invite), digest(os.environ['SKY_BOOTSTRAP']))
        else:
            valid = conn.execute('DELETE FROM invitations WHERE digest=%s AND expires_at>now() RETURNING 1',
                                 (digest(body.invite),)).fetchone()
        if not valid:
            raise HTTPException(403,'Неверный или истёкший код приглашения')
        row = conn.execute('''INSERT INTO accounts(username,password_hash,admin)
                              VALUES (%s,%s,%s) ON CONFLICT DO NOTHING RETURNING ''' + PUBLIC,
                           (body.username.lower(),password_hash(body.password),first)).fetchone()
        if not row:
            raise HTTPException(409,'Это имя уже занято')
        conn.execute('UPDATE accounts SET users=users+1 WHERE admin')
        return session(conn,row,body.device)


@api.post('/login')
def login(body: Credentials, request: Request):
    limit(request)
    with db() as conn:
        user = conn.execute('SELECT * FROM accounts WHERE username=%s FOR UPDATE',
                            (body.username.lower(),)).fetchone()
        known = user['password_hash'] if user else '00'*16+'.'+'00'*32
        calculated = password_hash(body.password,known.split('.')[0])
        if not secrets.compare_digest(known,calculated) or not user or not user['active']:
            raise HTTPException(401,'Проверьте имя, пароль и доступ к аккаунту')
        return session(conn,user,body.device)


@api.get('/me')
def me(user=Depends(current)):
    return public(user)


@api.post('/logout')
def logout(user=Depends(current)):
    return revoke(user['sid'],user)


@api.get('/sessions')
def devices(user=Depends(current)):
    with db() as conn:
        return conn.execute('''SELECT id, device, id=%s AS "current",created_at,expires_at,new_device,source_zone FROM sessions
                               WHERE owner=%s AND expires_at>now() ORDER BY created_at DESC''',
                            (user['sid'],user['id'])).fetchall()


@api.delete('/sessions/{sid}', dependencies=[Depends(access_confirmation)])
def revoke(sid: UUID, user=Depends(current)):
    with db() as conn:
        if not conn.execute('DELETE FROM sessions WHERE owner=%s AND id=%s',
                            (user['id'],sid)).rowcount:
            raise HTTPException(404,'Сессия не найдена')
        return {'ok':True}


@api.post('/invites', dependencies=[Depends(access_confirmation)])
def issue(user=Depends(administrator)):
    code = secrets.token_urlsafe(18)
    with db() as conn:
        conn.execute('DELETE FROM invitations WHERE expires_at<=now()')
        row = conn.execute("""INSERT INTO invitations(digest,expires_at) VALUES (%s,now()+interval '1 day')
                              RETURNING invite_id,expires_at""",(digest(code),)).fetchone()
        audit(conn,user,'Приглашение создано',str(row['invite_id']))
        return dict(invite=code, **row)



def audit(conn,user,action,subject):
    conn.execute('INSERT INTO access_log(actor,action,subject) VALUES(%s,%s,%s)',(user['id'],action,subject))


@api.get('/access-log')
def changes(user=Depends(administrator)):
    with db() as conn:
        return conn.execute('''SELECT a.username AS actor,l.action,l.subject,l.created_at FROM access_log l
            JOIN accounts a ON a.id=l.actor ORDER BY l.id DESC LIMIT 100''').fetchall()


class Label(Model):
    label: Name


@api.patch('/sessions/{sid}')
def rename(sid: UUID, body: Label, user=Depends(current)):
    with db() as conn:
        if len(body.label)>80 or not conn.execute('UPDATE sessions SET device=%s WHERE id=%s AND owner=%s',
                             (body.label,sid,user['id'])).rowcount:
            raise HTTPException(422,'Проверьте название и сеанс')
        return {'ok':True}


@api.get('/invites')
def invites(user=Depends(administrator)):
    with db() as conn:
        return conn.execute('''SELECT invite_id,label,expires_at FROM invitations
          WHERE expires_at>now() ORDER BY expires_at''').fetchall()


@api.patch('/invites/{code}')
def label(code: UUID, body: Label, user=Depends(administrator)):
    with db() as conn:
        if not conn.execute('UPDATE invitations SET label=%s WHERE invite_id=%s AND expires_at>now()',
                            (body.label,code)).rowcount:
            raise HTTPException(404,'Код недоступен')
        return {'ok':True}


@api.delete('/invites/{code}', dependencies=[Depends(access_confirmation)])
def cancel(code: UUID, user=Depends(administrator)):
    with db() as conn:
        if not conn.execute('DELETE FROM invitations WHERE invite_id=%s',(code,)).rowcount:
            raise HTTPException(404,'Код недоступен')
        audit(conn,user,'Приглашение отозвано',str(code))
        return {'ok':True}


@api.get('/users')
def users(user=Depends(administrator)):
    with db() as conn:
        return conn.execute('SELECT '+PUBLIC+',storage_group FROM accounts ORDER BY username').fetchall()


@api.patch('/users/{uid}', dependencies=[Depends(access_confirmation)])
def access(uid: UUID, body: State, user=Depends(administrator)):
    with db() as conn:
        row = conn.execute('''UPDATE accounts SET active=%s WHERE id=%s AND NOT admin
                              RETURNING '''+PUBLIC,(body.active,uid)).fetchone()
        if not row:
            raise HTTPException(409,'Невозможно изменить этот аккаунт')
        audit(conn,user,'Доступ восстановлен' if body.active else 'Доступ закрыт',row['username'])
        if not body.active:
            conn.execute('DELETE FROM sessions WHERE owner=%s',(uid,))
        conn.execute('UPDATE accounts SET users=users+1 WHERE admin')
        return row
