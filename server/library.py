"""Account-scoped routes, immutable flight logs and a transactional file archive."""
from hashlib import sha256
import os
from pathlib import Path
from typing import Literal
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from psycopg.types.json import Jsonb
from starlette.datastructures import UploadFile

from .auth import current, db
from .models import Flight, Route

api = APIRouter()
MAX_BYTES = int(os.getenv('SKY_MAX_MIB', '512')) * 1024**2
QUOTA = int(os.getenv('SKY_QUOTA_MIB', '10240')) * 1024**2
CHUNK = 512*1024
MIME = {'jpg':'image/jpeg','jpeg':'image/jpeg','png':'image/png','heic':'image/heic','webp':'image/webp',
        'mp4':'video/mp4','m4v':'video/mp4','mov':'video/quicktime','webm':'video/webm',
        'zip':'application/zip','bin':'application/octet-stream'}
FILE_FIELDS = 'id,name,kind,size,sha256,created_at,mime'
NOT_FOUND = 'Запись не найдена'


def change(conn, owner, table):
    # table only comes from literal endpoint names below.
    assert table in ('files','flights','routes')
    conn.execute(f'UPDATE accounts SET {table}={table}+1 WHERE id=%s',(owner,))


def remove(table, oid, user):
    assert table in ('files','flights','routes')
    with db() as conn:
        if not conn.execute(f'DELETE FROM {table} WHERE id=%s AND owner=%s',
                            (oid,user['id'])).rowcount:
            raise HTTPException(404,NOT_FOUND)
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
            'SELECT id,name,created_at,stats FROM flights WHERE owner=%s ORDER BY created_at DESC',
            (user['id'],))]


@api.get('/flights/{key}')
def detail(key: str,user=Depends(current)):
    with db() as conn:
        return unpack(conn.execute('''SELECT id,name,created_at,stats,samples AS "rows"
                                      FROM flights WHERE owner=%s AND id=%s''',(user['id'],key)).fetchone())


@api.post('/flights')
def upload_flight(body: Flight,user=Depends(current)):
    key = body.key()
    owner = user['id']
    with db() as conn:
        row = conn.execute('''INSERT INTO flights(owner,id,name,stats,samples)
                              VALUES (%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING
                              RETURNING id,name,created_at,stats''',
                           (owner,key,body.name,Jsonb(body.summary()),Jsonb(body.rows))).fetchone()
        if row:
            change(conn,owner,'flights')
        else:
            row = conn.execute('SELECT id,name,created_at,stats FROM flights WHERE owner=%s AND id=%s',
                               (owner,key)).fetchone()
        return unpack(row)


@api.delete('/flights/{key}')
def delete_flight(key: str,user=Depends(current)):
    return remove('flights',key,user)


@api.get('/routes')
def routes(user=Depends(current)):
    with db() as conn:
        return conn.execute('SELECT id,name,points,created_at FROM routes WHERE owner=%s ORDER BY created_at DESC',
                            (user['id'],)).fetchall()


@api.post('/routes')
def save_route(body: Route,user=Depends(current)):
    with db() as conn:
        row = conn.execute('''INSERT INTO routes(owner,name,points) VALUES (%s,%s,%s)
                              RETURNING id,name,points,created_at''',
                           (user['id'],body.name,Jsonb(body.model_dump()['points']))).fetchone()
        change(conn,user['id'],'routes')
        return row


@api.delete('/routes/{key}')
def delete_route(key: UUID,user=Depends(current)):
    return remove('routes',key,user)


@api.get('/files')
def files(user=Depends(current)):
    with db() as conn:
        return conn.execute(f'SELECT {FILE_FIELDS} FROM files WHERE owner=%s ORDER BY created_at DESC',
                            (user['id'],)).fetchall()


def store_file(upload, owner, kind):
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
        used = conn.execute('SELECT coalesce(sum(size),0) AS used FROM files WHERE owner=%s',
                            (owner,)).fetchone()['used']
        if used + upload.size > QUOTA:
            raise HTTPException(413,'Лимит архива исчерпан')
        meta = conn.execute(f'''INSERT INTO files(owner,name,kind,size,sha256,mime)
                               VALUES (%s,%s,%s,%s,%s,%s) RETURNING {FILE_FIELDS}''',
                            (owner,name,kind,upload.size,h.hexdigest(),MIME[ext])).fetchone()
        seq = 0
        while block := src.read(CHUNK):
            conn.execute('INSERT INTO file_chunks VALUES (%s,%s,%s)',(meta['id'],seq,block))
            seq += 1
        change(conn,owner,'files')
        return meta


@api.post('/files')
async def upload_file(request: Request,kind: Literal['media','firmware'], user=Depends(current)):
    async with request.form(max_files=1,max_fields=1) as form:
        upload = form.get('file')
        if not isinstance(upload,UploadFile):
            raise HTTPException(422,'Выберите файл')
        return await run_in_threadpool(store_file, upload, user['id'], kind)


@api.get('/files/{key}')
def download(key: UUID, user=Depends(current)):
    with db() as conn:
        meta = conn.execute('SELECT name,size,mime,sha256 FROM files WHERE owner=%s AND id=%s',
                            (user['id'],key)).fetchone()
    if not meta:
        raise HTTPException(404,NOT_FOUND)

    def blocks():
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
