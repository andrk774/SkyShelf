"""Account-scoped routes, immutable flight logs and a transactional file archive."""
from hashlib import sha256
from base64 import b64decode
from binascii import Error as Base64Error
import os
from pathlib import Path
from typing import Literal
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Query, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from psycopg.types.json import Jsonb
from starlette.datastructures import UploadFile

from .auth import current, db
from .models import Flight, Route, Model
from .history import record_version, workspace

api = APIRouter()
MAX_BYTES = int(os.getenv('SKY_MAX_MIB', '512')) * 1024**2
QUOTA = int(os.getenv('SKY_QUOTA_MIB', '10240')) * 1024**2
GROUPS = {'standard': QUOTA,
          'guest': int(os.getenv('SKY_GUEST_MIB') or '1024') * 1024**2,
          'archive': int(os.getenv('SKY_ARCHIVE_MIB') or '51200') * 1024**2}
if min(GROUPS.values()) < 0:
    raise ValueError('Storage quotas must be nonnegative')


def quota(conn, owner):
    return GROUPS[conn.execute('SELECT storage_group FROM accounts WHERE id=%s', (owner,)).fetchone()['storage_group']]


CHUNK = 512*1024
MIME = {'jpg':'image/jpeg','jpeg':'image/jpeg','png':'image/png','heic':'image/heic','webp':'image/webp',
        'mp4':'video/mp4','m4v':'video/mp4','mov':'video/quicktime','webm':'video/webm',
        'zip':'application/zip','bin':'application/octet-stream'}
FILE_FIELDS = 'id,name,kind,size,sha256,created_at,workspace,mime,poster IS NOT NULL AS has_poster'
NOT_FOUND = 'Запись не найдена'


def change(conn, owner, table):
    # table only comes from literal endpoint names below.
    assert table in ('files','flights','routes')
    conn.execute(f'UPDATE accounts SET {table}={table}+1 WHERE id=%s',(owner,))


def file_changed(conn, owner, file_id, removed=False):
    rev=conn.execute('UPDATE accounts SET files=files+1 WHERE id=%s RETURNING files',(owner,)).fetchone()['files']
    conn.execute('INSERT INTO file_history(owner,revision,file_id,removed) VALUES (%s,%s,%s,%s)',
                 (owner,rev,file_id,removed))


def remove(table, oid, user):
    assert table in ('files','flights','routes')
    with db() as conn:
        if not conn.execute(f'DELETE FROM {table} WHERE id=%s AND owner=%s',
                            (oid,user['id'])).rowcount:
            raise HTTPException(404,NOT_FOUND)
        if table=='files':
            file_changed(conn,user['id'],oid,True)
        else:
            change(conn,user['id'],table)
        return {'ok':True}


def unpack(row):
    if not row:
        raise HTTPException(404,NOT_FOUND)
    row.update(row.pop('stats'))
    return row


@api.get('/flights')
def logs(user=Depends(current)):
    with db() as conn:
        return [unpack(row) for row in conn.execute(
            'SELECT id,name,note,revision,created_at,project,workspace,stats,octet_length(samples::text) AS row_bytes FROM flights WHERE owner=%s ORDER BY created_at DESC',
            (user['id'],))]


@api.get('/flights/{key}')
def detail(key: str,user=Depends(current)):
    with db() as conn:
        return unpack(conn.execute('''SELECT id,name,note,revision,created_at,project,workspace,stats,samples AS "rows"
                                      FROM flights WHERE owner=%s AND id=%s''',(user['id'],key)).fetchone())


@api.post('/flights')
def upload_flight(body: Flight,request: Request,user=Depends(current),space=Depends(workspace)):
    key = body.key()
    owner = user['id']
    with db() as conn:
        row = conn.execute('''INSERT INTO flights(owner,id,name,stats,samples,workspace)
                              VALUES (%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING
                              RETURNING id,name,note,revision,created_at,project,workspace,stats''',
                           (owner,key,body.name,Jsonb(body.summary()),Jsonb(body.rows),space)).fetchone()
        if row:
            record_version(conn,user,key,row,request.headers.get('x-sky-time-zone'))
            change(conn,owner,'flights')
        else:
            row = conn.execute('SELECT id,name,note,revision,created_at,project,workspace,stats FROM flights WHERE owner=%s AND id=%s',
                               (owner,key)).fetchone()
        return unpack(row)


@api.delete('/flights/{key}')
def delete_flight(key: str,user=Depends(current)):
    return remove('flights',key,user)


@api.get('/routes')
def routes(user=Depends(current)):
    with db() as conn:
        return conn.execute('SELECT id,name,points,created_at,workspace FROM routes WHERE owner=%s ORDER BY created_at DESC',
                            (user['id'],)).fetchall()


@api.post('/routes')
def save_route(body: Route,user=Depends(current),space=Depends(workspace)):
    with db() as conn:
        row = conn.execute('''INSERT INTO routes(owner,name,points,workspace) VALUES (%s,%s,%s,%s)
                              RETURNING id,name,points,created_at,workspace''',
                           (user['id'],body.name,Jsonb(body.model_dump()['points']),space)).fetchone()
        change(conn,user['id'],'routes')
        return row


@api.delete('/routes/{key}')
def delete_route(key: UUID,user=Depends(current)):
    return remove('routes',key,user)


@api.get('/files')
def files(user=Depends(current), limit: int | None=Query(None,ge=1,le=200), after: UUID | None=None):
    with db() as conn:
        conn.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')
        owner=user['id']
        args=[owner]
        query=f'SELECT {FILE_FIELDS} FROM files WHERE owner=%s'
        if after is not None:
            cursor=conn.execute('SELECT created_at FROM files WHERE owner=%s AND id=%s',(owner,after)).fetchone()
            if not cursor:
                raise HTTPException(409,'Список изменился. Обновите страницу.')
            query+=' AND (created_at,id)<(%s,%s)'
            args.extend([cursor['created_at'],after])
        query+=' ORDER BY created_at DESC,id DESC'
        if limit is None:
            return conn.execute(query,args).fetchall()
        rows=conn.execute(query+' LIMIT %s', [*args,limit+1]).fetchall()
        version=conn.execute('SELECT files FROM accounts WHERE id=%s',(owner,)).fetchone()['files']
        return {'items':rows[:limit],'after':rows[limit-1]['id'] if len(rows)>limit else None,'revision':version}


@api.get('/files/changes')
def changes(since: int=Query(ge=0,le=2**63-1),user=Depends(current)):
    owner=user['id']
    with db() as conn:
        conn.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')
        version=conn.execute('SELECT files FROM accounts WHERE id=%s',(owner,)).fetchone()['files']
        result=dict(revision=version,reset=True,items=[],removed=[])
        if since>version or version-since>2000:
            return result
        events=conn.execute("""SELECT revision,file_id AS id,removed,changed_at AS removed_at
            FROM file_history WHERE owner=%s AND revision>%s AND changed_at>=now()-interval '30 days'
            ORDER BY revision""",(owner,since)).fetchall()
        # Missing history can also mean that this account predates change tracking.
        if len(events)!=version-since:
            return result
        result['reset']=False
        ids=[event['id'] for event in events if not event['removed']]
        if ids:
            result['items']=conn.execute(f'SELECT {FILE_FIELDS} FROM files WHERE owner=%s AND id=ANY(%s) ORDER BY created_at DESC,id DESC',
                                         (owner,ids)).fetchall()
        result['removed']=[{k:v for k,v in event.items() if k!='removed'} for event in events if event['removed']]
        return result


def store_file(upload, owner, kind, workspace='family'):
    name = (upload.filename or '').strip()
    ext = Path(name).suffix[1:].lower()
    if not name or len(name)>200 or any(ord(c)<32 or c in '/\\' for c in name):
        raise HTTPException(422,'Проверьте имя файла')
    if ext not in MIME or ((ext in ('zip','bin')) != (kind=='firmware')):
        raise HTTPException(415,'Выберите файл поддерживаемого формата для этого раздела')
    if not upload.size or upload.size > MAX_BYTES:
        raise HTTPException(413,'Файл пуст или слишком велик')
    h = sha256()
    src = upload.file
    while block := src.read(CHUNK):
        h.update(block)
    src.seek(0)
    with db() as conn:
        # Serialize the quota check and insert for devices using the same account.
        conn.execute('SELECT pg_advisory_xact_lock(hashtextextended(%s,0))',(str(owner),))
        prior = conn.execute(f'SELECT {FILE_FIELDS} FROM files WHERE owner=%s AND kind=%s AND sha256=%s',
                             (owner,kind,h.hexdigest())).fetchone()
        if prior:
            return prior
        used = conn.execute("""SELECT coalesce(sum(size),0) AS used FROM (
              SELECT size+coalesce(octet_length(poster),0) AS size FROM files WHERE owner=%s UNION ALL
              SELECT size FROM uploads WHERE owner=%s AND updated_at>=now()-interval '24 hours'
            ) f""",(owner,owner)).fetchone()['used']
        if used + upload.size > quota(conn,owner):
            raise HTTPException(413,'Лимит архива исчерпан')
        meta = conn.execute(f'''INSERT INTO files(owner,name,kind,size,sha256,mime,workspace)
                               VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING {FILE_FIELDS}''',
                            (owner,name,kind,upload.size,h.hexdigest(),MIME[ext],workspace)).fetchone()
        seq = 0
        while block := src.read(CHUNK):
            conn.execute('INSERT INTO file_chunks VALUES (%s,%s,%s)',(meta['id'],seq,block))
            seq += 1
        file_changed(conn,owner,meta['id'])
        return meta


@api.post('/files')
async def upload_file(request: Request,kind: Literal['media','firmware'], user=Depends(current),space=Depends(workspace)):
    async with request.form(max_files=1,max_fields=1) as form:
        upload = form.get('file')
        if not isinstance(upload,UploadFile):
            raise HTTPException(422,'Выберите файл')
        return await run_in_threadpool(store_file, upload, user['id'], kind, space)


class Frame(Model):
    jpeg: str


@api.post('/files/{key}/poster')
def attach_poster(key: UUID, body: Frame, user=Depends(current)):
    try:
        data=b64decode(body.jpeg,validate=True)
    except (Base64Error,ValueError):
        raise HTTPException(422,'Проверьте данные миниатюры')
    if not 16<=len(data)<=65536 or not data.startswith(b'\xff\xd8\xff') or not data.endswith(b'\xff\xd9'):
        raise HTTPException(422,'Ожидается миниатюра JPEG до 64 КиБ')
    owner=user['id']
    with db() as conn:
        conn.execute('SELECT pg_advisory_xact_lock(hashtextextended(%s,0))',(str(owner),))
        row=conn.execute("""SELECT size FROM files WHERE id=%s AND owner=%s AND kind='media'
            FOR UPDATE""",(key,owner)).fetchone()
        if not row:
            raise HTTPException(404,NOT_FOUND)
        if len(data)>=row['size']:
            raise HTTPException(422,'Миниатюра должна быть меньше оригинала')
        used=conn.execute("""SELECT coalesce(sum(size),0) AS used FROM (
            SELECT size+CASE WHEN id=%s THEN 0 ELSE coalesce(octet_length(poster),0) END AS size FROM files WHERE owner=%s
            UNION ALL SELECT size FROM uploads WHERE owner=%s AND updated_at>=now()-interval '24 hours') s""",
            (key,owner,owner)).fetchone()['used']
        if used+len(data)>quota(conn,owner):
            raise HTTPException(413,'Лимит архива исчерпан')
        conn.execute('UPDATE files SET poster=%s WHERE owner=%s AND id=%s',(data,owner,key))
        file_changed(conn,owner,key)
        return {'size':len(data)}


@api.get('/files/{key}/poster')
def poster(key: UUID, user=Depends(current)):
    with db() as conn:
        row=conn.execute('SELECT poster FROM files WHERE id=%s AND owner=%s AND poster IS NOT NULL',
                         (key,user['id'])).fetchone()
        if not row:
            raise HTTPException(404,NOT_FOUND)
        return Response(row['poster'],media_type='image/jpeg',headers={'Content-Disposition':'attachment; filename="frame.jpg"'})


@api.get('/files/{key}')
def download(key: UUID, user=Depends(current)):
    with db() as conn:
        meta = conn.execute('SELECT id,owner,kind,name,size,mime,sha256,object_sha FROM files WHERE owner=%s AND id=%s',
                            (user['id'],key)).fetchone()
    if not meta:
        raise HTTPException(404,NOT_FOUND)

    def blocks():
        from .media_store import read_primary
        primary=read_primary(meta)
        if primary is not None:
            with primary:
                while part := primary.read(CHUNK):
                    yield part
            return
        with db() as conn, conn.cursor(name='download') as cursor:
            cursor.itersize = 1
            cursor.execute('''SELECT c.data FROM file_chunks c JOIN files f ON c.file_id=f.id
                              WHERE c.file_id=%s AND f.owner=%s ORDER BY c.seq''',(key,user['id']))
            for row in cursor:
                yield bytes(row['data'])

    return StreamingResponse(blocks(),media_type=meta['mime'],headers={
        'Content-Disposition':"attachment; filename*=UTF-8''"+quote(meta['name'],safe=''),
        'Content-Length':str(meta['size']),'X-Content-SHA256':meta['sha256']})


@api.delete('/files/{key}')
def delete_file(key: UUID,user=Depends(current)):
    return remove('files',key,user)
