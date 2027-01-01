"""Resumable archive writes, explicit report sharing and service diagnostics."""
import hashlib
import secrets
import os
from pathlib import Path
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import Field
from psycopg.types.json import Jsonb

from .auth import access_confirmation, current, db, administrator, audit
from .models import Model, Name
from .history import Move, TimeZone, record_version, validate_zone, workspace
from .library import FILE_FIELDS, MAX_BYTES, GROUPS, quota, MIME, CHUNK, change, file_changed, unpack

api = APIRouter()


class Revision(Model):
    revision: int = Field(ge=1, le=2**63-1)
    name: Name
    note: str = Field(max_length=1000)


@api.post('/flights/{key}/edit')
def edit(key: str, body: Revision, request: Request, user=Depends(current)):
    owner = user['id']
    with db() as conn:
        previous = conn.execute("""SELECT revision,name,note,created_at FROM flights
            WHERE owner=%s AND id=%s FOR UPDATE""",(owner,key)).fetchone()
        if not previous or body.revision>previous['revision']:
            raise HTTPException(409, 'Запись уже изменена. Обновите список.')
        # Older records lack edit times and author attribution. Do not invent them.
        conn.execute("""INSERT INTO flight_versions(owner,flight,revision,conflict,name,note,changed_at)
            VALUES (%s,%s,%s,false,%s,%s,%s) ON CONFLICT DO NOTHING""",
            (owner,key,previous['revision'],previous['name'],previous['note'],previous['created_at']))
        zone=request.headers.get('x-sky-time-zone')
        if previous['revision'] == body.revision:
            row = conn.execute("""UPDATE flights SET name=%s,note=%s,revision=revision+1
                WHERE owner=%s AND id=%s RETURNING id,name,note,revision,stats,created_at""",
                (body.name,body.note,owner,key)).fetchone()
            record_version(conn,user,key,row,zone)
            change(conn,owner,'flights')
            return unpack(row)
        record_version(conn,user,key,body.model_dump(),zone,conflict=True)
    # Commit the private draft before returning a conflict to old and new clients.
    raise HTTPException(409,'Запись изменилась. Оба варианта сохранены. Откройте историю версий.')


@api.get('/flights/{key}/versions')
def history(key: str,user=Depends(current)):
    with db() as conn:
        found=conn.execute("""SELECT revision,name,note,created_at AS changed_at FROM flights
            WHERE owner=%s AND id=%s""",(user['id'],key)).fetchone()
        if not found:
            raise HTTPException(404,'Запись не найдена')
        rows=conn.execute("""SELECT revision,name,note,changed_at,source_zone,conflict,author,device
            FROM flight_versions WHERE owner=%s AND flight=%s ORDER BY id DESC LIMIT 100""",
            (user['id'],key)).fetchall()
        return rows or [dict(found,conflict=False,author=None,device=None,source_zone=None)]


@api.patch('/sessions/{sid}/zone')
def session_zone(sid: UUID,body: TimeZone,user=Depends(current)):
    with db() as conn:
        validate_zone(conn,body.zone)
        if not conn.execute('UPDATE sessions SET source_zone=%s WHERE id=%s AND owner=%s',
                            (body.zone,sid,user['id'])).rowcount:
            raise HTTPException(404,'Сеанс не найден')
        return {'ok':True}


@api.get('/workspaces')
def supported_spaces(user=Depends(current)):
    return ['family','work']


@api.post('/workspace')
def move(body: Move,user=Depends(current)):
    owner=user['id']
    key=body.identifier()
    table={'files':'files','routes':'routes','flights':'flights'}[body.resource]
    with db() as conn:
        if not conn.execute(f"""UPDATE {table} SET workspace=%s
                WHERE owner=%s AND id=%s AND workspace=%s""",(body.target,owner,key,body.source)).rowcount:
            raise HTTPException(409,'Проверьте текущее пространство и запись')
        if table=='files':
            file_changed(conn,owner,key)
        else:
            change(conn,owner,table)
        return {'ok':True}


class Share(Model):
    username: Name
    days: int = Field(ge=1, le=30, default=7)
    reason: str = Field(max_length=120,default='')
    project: str = Field(max_length=80,default='')
    include: list[str] = Field(max_length=49,default_factory=list)


@api.post('/flights/{key}/observers', dependencies=[Depends(access_confirmation)])
def grant(key: str, body: Share, user=Depends(current)):
    flights=list(dict.fromkeys([key,*body.include]))
    if len(flights)>1 and not body.project.strip():
        raise HTTPException(422,'Укажите название проекта')
    with db() as conn:
        rows=conn.execute("""INSERT INTO observers(owner,flight,viewer,expires_at,reason,project)
            SELECT f.owner, f.id, a.id, now() + make_interval(days => %s),%s,%s
            FROM flights f JOIN accounts a ON a.username=%s AND a.active AND a.id<>f.owner
            WHERE f.owner=%s AND f.id=ANY(%s)
            ON CONFLICT(owner,flight,viewer) DO UPDATE SET expires_at=excluded.expires_at,
            reason=excluded.reason,project=excluded.project
            RETURNING viewer,expires_at""",(body.days,body.reason.strip(),body.project.strip(),
                body.username.lower(),user['id'],flights)).fetchall()
        if len(rows)!=len(flights):
            raise HTTPException(404,'Проверьте получателя и выбранные полёты')
        audit(conn,user,'Просмотр разрешён',body.username.lower())
        return dict(rows[0],count=len(rows))


@api.get('/observers')
def grants(user=Depends(current)):
    with db() as conn:
        return conn.execute("""SELECT o.flight,o.viewer,o.expires_at,o.reason,o.project,a.username FROM observers o
            JOIN accounts a ON a.id=o.viewer WHERE o.owner=%s AND expires_at>now()""", (user['id'],)).fetchall()


@api.delete('/flights/{key}/observers/{viewer}', dependencies=[Depends(access_confirmation)])
def revoke(key: str, viewer: UUID, user=Depends(current)):
    with db() as conn:
        if not conn.execute('DELETE FROM observers WHERE owner=%s AND flight=%s AND viewer=%s',
                            (user['id'], key, viewer)).rowcount:
            raise HTTPException(404, 'Доступ уже отозван')
        audit(conn,user,'Просмотр отозван',str(viewer))
        return {'ok': True}


@api.get('/reports')
def reports(user=Depends(current)):
    with db() as conn:
        # Keep the projection identical to the preview. No samples, IDs, names of people or notes.
        return conn.execute("""SELECT f.name, o.project, f.stats->'duration_s' AS duration_s,
            f.stats->'distance_m' AS distance_m,o.expires_at FROM observers o
            JOIN accounts a ON a.id=o.owner AND a.active
            JOIN flights f ON f.owner=o.owner AND f.id=o.flight
            WHERE o.viewer=%s AND o.expires_at>now() ORDER BY o.created_at DESC""",
            (user['id'],)).fetchall()


class Upload(Model):
    name: str = Field(min_length=1, max_length=200, pattern=r'^[^/\\\x00-\x1f\x7f]+$')
    size: int = Field(gt=0, le=MAX_BYTES)
    kind: Literal['media', 'firmware']
    sha256: str = Field(pattern=r'^[a-f0-9]{64}$')


def lock(conn, owner):
    conn.execute('SELECT pg_advisory_xact_lock(hashtextextended(%s,0))', (str(owner),))


class Appearance(Model):
    dark: bool
    contrast: bool
    large: bool


class Preferences(Model):
    stars: list[Name] | None = Field(None,max_length=200)
    appearance: Appearance | None = None
    imperial: bool | None = None


@api.get('/preferences')
def preferences(user=Depends(current)):
    with db() as conn:
        return conn.execute('SELECT preferences FROM accounts WHERE id=%s',(user['id'],)).fetchone()['preferences']


@api.post('/preferences')
def patch_preferences(body: Preferences,user=Depends(current)):
    update=body.model_dump(exclude_none=True)
    if not update:
        raise HTTPException(422,'Выберите категории для переноса')
    with db() as conn:
        conn.execute('UPDATE accounts SET preferences=preferences || %s WHERE id=%s',(Jsonb(update),user['id']))
    return {'saved':list(update)}


class StorageGroup(Model):
    group: Literal['guest','archive','standard']


@api.post('/users/{uid}/storage', dependencies=[Depends(access_confirmation)])
def storage(uid: UUID, body: StorageGroup, user=Depends(administrator)):
    with db() as conn:
        lock(conn, uid)
        account=conn.execute('UPDATE accounts SET storage_group=%s WHERE id=%s RETURNING username',
                             (body.group,uid)).fetchone()
        if not account:
            raise HTTPException(404,'Аккаунт не найден')
        audit(conn,user,'Квота · '+body.group,account['username'])
        conn.execute('UPDATE accounts SET users=users+1 WHERE admin')
        return dict(group=body.group,quota=GROUPS[body.group])


@api.post('/uploads')
def begin(body: Upload, user=Depends(current),space=Depends(workspace)):
    ext = Path(body.name).suffix[1:].lower()
    if ext not in MIME or (ext in ('zip','bin')) != (body.kind=='firmware'):
        raise HTTPException(415, 'Формат файла не поддерживается')
    owner = user['id']
    with db() as conn:
        lock(conn, owner)
        conn.execute("DELETE FROM uploads WHERE owner=%s AND updated_at < now()-interval '24 hours'", (owner,))
        match = conn.execute(f'SELECT {FILE_FIELDS} FROM files WHERE owner=%s AND kind=%s AND sha256=%s',
                             (owner,body.kind,body.sha256)).fetchone()
        if match:
            return {'file':match}
        old = conn.execute('SELECT id,received,size,workspace FROM uploads WHERE owner=%s AND kind=%s AND sha256=%s',
                           (owner,body.kind,body.sha256)).fetchone()
        if old:
            if old.pop('workspace')!=space:
                raise HTTPException(409,'Возобновите передачу из исходного пространства')
            if old['size']!=body.size:
                raise HTTPException(409,'Размер не совпадает')
            return dict(old,chunk=CHUNK)
        total = conn.execute("""SELECT coalesce(sum(size),0) AS used, count(*) FILTER (WHERE pending) AS active
            FROM (SELECT size+coalesce(octet_length(poster),0) AS size,false AS pending FROM files WHERE owner=%s UNION ALL
            SELECT size,true FROM uploads WHERE owner=%s) u""",(owner,owner)).fetchone()
        if total['active']>=8 or total['used']+body.size>quota(conn,owner):
            raise HTTPException(413,'Превышен лимит архива или незаконченных загрузок')
        item = conn.execute("""INSERT INTO uploads(owner,kind,name,size,sha256,workspace) VALUES(%s,%s,%s,%s,%s,%s)
            RETURNING id,received,size""", (owner,body.kind,body.name,body.size,body.sha256,space)).fetchone()
        return dict(item,chunk=CHUNK)


def append_part(key, owner, offset, block):
    with db() as conn:
        lock(conn, owner)
        item=conn.execute('SELECT * FROM uploads WHERE id=%s AND owner=%s FOR UPDATE',(key,owner)).fetchone()
        if not item:
            raise HTTPException(404,'Нет активной загрузки')
        if offset!=item['received'] or len(block)!=min(CHUNK,item['size']-offset):
            raise HTTPException(409,'Неверное смещение или длина блока')
        conn.execute('INSERT INTO upload_parts VALUES (%s,%s,%s)',(key,offset//CHUNK,block))
        received=offset+len(block)
        conn.execute('UPDATE uploads SET received=%s,updated_at=now() WHERE id=%s',(received,key))
        if received<item['size']:
            return {'received':received}
        digest=hashlib.sha256()
        with conn.cursor(name='parts') as cursor:
            cursor.execute('SELECT data FROM upload_parts WHERE upload_id=%s ORDER BY seq',(key,))
            cursor.itersize=4
            for part in cursor:
                digest.update(part['data'])
        # Commit deletion of an invalid upload even on a hash mismatch.
        if digest.hexdigest()!=item['sha256']:
            conn.execute('DELETE FROM uploads WHERE id=%s',(key,))
            return None
        mime=MIME[Path(item['name']).suffix[1:].lower()]
        meta=conn.execute(f"""INSERT INTO files(owner,kind,name,size,sha256,mime,workspace) VALUES (%s,%s,%s,%s,%s,%s,%s)
            ON CONFLICT DO NOTHING RETURNING {FILE_FIELDS}""",
            (owner,item['kind'],item['name'],received,item['sha256'],mime,item['workspace'])).fetchone()
        if meta:
            conn.execute('INSERT INTO file_chunks SELECT %s,seq,data FROM upload_parts WHERE upload_id=%s',
                         (meta['id'],key))
            file_changed(conn,owner,meta['id'])
        else:
            meta=conn.execute(f'SELECT {FILE_FIELDS} FROM files WHERE owner=%s AND kind=%s AND sha256=%s',
                              (owner,item['kind'],item['sha256'])).fetchone()
        conn.execute('DELETE FROM uploads WHERE id=%s',(key,))
        return {'received':received,'file':meta}


@api.put('/uploads/{key}')
async def part(key: UUID, offset: int, request: Request, user=Depends(current)):
    data=await request.body()
    if not 0<len(data)<=CHUNK:
        raise HTTPException(413,'Проверьте размер части')
    result=await run_in_threadpool(append_part,key,user['id'],offset,data)
    if not result:
        raise HTTPException(422,'Контрольная сумма не совпала. Начните заново.')
    return result


@api.delete('/uploads/{key}')
def discard(key: UUID, user=Depends(current)):
    with db() as conn:
        conn.execute('DELETE FROM uploads WHERE id=%s AND owner=%s',(key,user['id']))
        return Response(status_code=204)


@api.get('/operations')
def diagnostics(user=Depends(administrator)):
    with db() as conn:
        checks=conn.execute('SELECT * FROM backup_checks ORDER BY checked_at DESC LIMIT 100').fetchall()
        storage=conn.execute('SELECT kind,mime,sum(size)::bigint AS bytes FROM files GROUP BY kind,mime ORDER BY 3 DESC').fetchall()
        return dict(conn.execute("""SELECT now() AS server_time,pg_database_size(current_database()) AS bytes,
            (SELECT count(*) FROM uploads) AS uploads,
            (SELECT count(*) FROM service_starts WHERE started_at > now()-interval '10 minutes') AS starts,
            (SELECT count(*) FROM pg_stat_activity WHERE datname=current_database()) AS connections,
            current_setting('max_connections')::int AS max_connections,
            (SELECT count(*) FROM pg_stat_activity WHERE datname=current_database()
             AND state='active' AND query_start<now()-interval '2 seconds') AS slow,
            (SELECT count(*) FROM accounts WHERE active) AS users,
            (SELECT count(*) FROM sessions WHERE expires_at>now()) AS sessions""").fetchone(),
            last_check=checks[0] if checks else None,checks=checks,storage=storage,
            schema_version=2,min_protocol=1,quota=quota(conn,user["id"]),limit=MAX_BYTES,groups=GROUPS)


@api.get('/metrics')
def metrics(user=Depends(administrator)):
    data=diagnostics(user)
    names=('bytes','uploads','sessions','users','starts','connections','max_connections','slow')
    lines=[f'# TYPE skyshelf_{name} gauge\nskyshelf_{name} {data[name]}\n' for name in names]
    return Response(''.join(lines),media_type='text/plain; version=0.0.4; charset=utf-8')

def clear_expired_accounts():
    with db() as conn:
        conn.execute("DELETE FROM handoffs WHERE expires_at<=now()")
        conn.execute("DELETE FROM file_history WHERE changed_at<now()-interval '30 days'")
        conn.execute("DELETE FROM accounts WHERE NOT admin AND delete_at<=now()")


@api.get('/personal')
def personal(user=Depends(current)):
    return dict(delete_at=user['delete_at'],retention_days=os.getenv('SKY_RETENTION','7'),
                weekly=os.getenv('SKY_WEEKLY','0'),monthly=os.getenv('SKY_MONTHLY','0'))


class Confirmation(Model):
    password: str = Field(min_length=10,max_length=128)


@api.post('/personal/export', dependencies=[Depends(access_confirmation)])
def export_data(body: Confirmation,request: Request,user=Depends(current)):
    from .auth import limit,password_hash
    limit(request)
    owner=user['id']
    with db() as conn:
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        result=conn.execute('SELECT username,created_at,delete_at,preferences FROM accounts WHERE id=%s',(owner,)).fetchone()
        if not result:
            raise HTTPException(401)
        known=conn.execute('SELECT password_hash FROM accounts WHERE id=%s',(owner,)).fetchone()['password_hash']
        if not secrets.compare_digest(known,password_hash(body.password,known.split('.')[0])):
            raise HTTPException(403,'Подтвердите пароль')
        for key,query in {
            'flights':'SELECT id,name,project,created_at,note,revision,stats,samples,workspace FROM flights',
            'versions':'SELECT flight,revision,conflict,name,note,author,device,source_zone,changed_at FROM flight_versions',
            'routes':'SELECT id,name,points,created_at,workspace FROM routes',
            'files':f'SELECT {FILE_FIELDS} FROM files',
            'sessions':'SELECT device,created_at,expires_at,source_zone FROM sessions',
            'shared':'SELECT flight,reason,created_at,expires_at FROM observers'
        }.items():
            result[key]=conn.execute(query+' WHERE owner=%s',(owner,)).fetchall()
        return result


class DeletionRequest(Model):
    username: str = Field(min_length=3,max_length=40)
    password: str = Field(min_length=10,max_length=128)


@api.post('/personal/deletion', dependencies=[Depends(access_confirmation)])
def request_deletion(body: DeletionRequest,request: Request,user=Depends(current)):
    from .auth import limit, password_hash
    if user['admin']:
        raise HTTPException(409,'Удаление аккаунта администратора запрещено.')
    limit(request)
    with db() as conn:
        account=conn.execute('SELECT * FROM accounts WHERE id=%s AND NOT admin FOR UPDATE',(user['id'],)).fetchone()
        if not account or account['username']!=body.username.lower():
            raise HTTPException(403,'Проверьте имя и пароль')
        known=account['password_hash']
        if not secrets.compare_digest(known,password_hash(body.password,known.split('.')[0])):
            raise HTTPException(403,'Проверьте имя и пароль')
        return conn.execute("""UPDATE accounts SET delete_at=coalesce(delete_at,now()+interval '7 days')
            WHERE id=%s RETURNING delete_at""",(user['id'],)).fetchone()


@api.delete('/personal/deletion', dependencies=[Depends(access_confirmation)])
def cancel_deletion(user=Depends(current)):
    with db() as conn:
        if not conn.execute('UPDATE accounts SET delete_at=NULL WHERE id=%s AND delete_at>now()',
                            (user['id'],)).rowcount:
            raise HTTPException(409,'Нет заявки в периоде отмены')
        return Response(status_code=204)
