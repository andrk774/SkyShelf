"""Two-person transfer of an explicitly selected set of flights."""
import secrets
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field
from psycopg.types.json import Jsonb

from .auth import access_confirmation, current, db, audit, limit, password_hash
from .library import change
from .models import Model, Name

api = APIRouter()


class Approval(Model):
    password: str = Field(min_length=10, max_length=128)


class Offer(Approval):
    project: Name
    recipient: Name
    flights: list[str] = Field(min_length=1, max_length=50)


def confirm(conn, user, password):
    row = conn.execute('SELECT password_hash FROM accounts WHERE id=%s AND active AND delete_at IS NULL',
                       (user['id'],)).fetchone()
    if not row or not secrets.compare_digest(row['password_hash'],
            password_hash(password, row['password_hash'].split('.')[0])):
        raise HTTPException(403, 'Проверьте пароль и состояние профиля')


@api.get('/handoffs')
def offers(user=Depends(current)):
    with db() as conn:
        return conn.execute("""SELECT h.id,a.username AS sender,b.username AS recipient,
            h.recipient=%s AS incoming,h.project,h.expires_at,jsonb_array_length(h.snapshot) AS count
            FROM handoffs h JOIN accounts a ON h.owner=a.id JOIN accounts b ON h.recipient=b.id
            WHERE (h.owner=%s OR h.recipient=%s) AND h.expires_at>now() ORDER BY h.expires_at""",
            (user['id'],)*3).fetchall()


def snapshot(conn, owner, ids):
    rows = conn.execute("""SELECT id,revision,created_at::text AS created FROM flights
        WHERE owner=%s AND id=ANY(%s) ORDER BY id FOR UPDATE""", (owner,ids)).fetchall()
    if len(rows)!=len(ids):
        raise HTTPException(409, 'Проверьте перечень записей')
    return rows


@api.post('/handoffs', dependencies=[Depends(access_confirmation)])
def propose(body: Offer, request: Request, user=Depends(current)):
    limit(request)
    owner=user['id']
    with db() as conn:
        confirm(conn,user,body.password)
        target=conn.execute("""SELECT id FROM accounts WHERE username=%s AND active
            AND delete_at IS NULL AND id<>%s""",(body.recipient.lower(),owner)).fetchone()
        if not target:
            raise HTTPException(404,'Получатель недоступен')
        rows=snapshot(conn,owner,body.flights)
        audit(conn,user,'Предложена передача',body.recipient.lower())
        return conn.execute("""INSERT INTO handoffs(owner,recipient,project,snapshot) VALUES (%s,%s,%s,%s)
            RETURNING id,expires_at""",(owner,target['id'],body.project,Jsonb(rows))).fetchone()


@api.delete('/handoffs/{key}', dependencies=[Depends(access_confirmation)])
def cancel(key: UUID,user=Depends(current)):
    with db() as conn:
        if not conn.execute('DELETE FROM handoffs WHERE id=%s AND (owner=%s OR recipient=%s)',
                            (key,user['id'],user['id'])).rowcount:
            raise HTTPException(404,'Предложение недоступно')
        audit(conn,user,'Передача отменена',str(key))
        return {'ok':True}


@api.post('/handoffs/{key}/accept', dependencies=[Depends(access_confirmation)])
def accept(key: UUID, body: Approval, request: Request, user=Depends(current)):
    limit(request)
    target=user['id']
    with db() as conn:
        confirm(conn,user,body.password)
        offer=conn.execute("""SELECT * FROM handoffs WHERE id=%s AND recipient=%s
            AND expires_at>now() FOR UPDATE""",(key,target)).fetchone()
        if not offer:
            raise HTTPException(404,'Предложение недоступно')
        owner=offer['owner']
        ids=[row['id'] for row in offer['snapshot']]
        if snapshot(conn,owner,ids)!=offer['snapshot']:
            raise HTTPException(409,'Записи изменились. Запросите новое предложение.')
        active=conn.execute("""SELECT id FROM accounts WHERE id IN (%s,%s) AND active
            AND delete_at IS NULL ORDER BY id FOR UPDATE""",(owner,target)).fetchall()
        if len(active)!=2:
            raise HTTPException(409,'Один из профилей недоступен')
        inserted=conn.execute("""INSERT INTO flights(owner,id,name,created_at,stats,samples,note,revision,project)
            SELECT %s,id,name,created_at,stats,samples,note,revision,%s FROM flights WHERE owner=%s AND id=ANY(%s)
            ON CONFLICT DO NOTHING""",(target,offer['project'],owner,ids)).rowcount
        if inserted!=len(ids):
            raise HTTPException(409,'Часть записей уже есть у получателя. Передача отменена.')
        conn.execute('DELETE FROM flights WHERE owner=%s AND id=ANY(%s)',(owner,ids))
        conn.execute('DELETE FROM handoffs WHERE id=%s',(key,))
        change(conn,owner,'flights')
        change(conn,target,'flights')
        audit(conn,user,'Передача принята',str(key))
        return dict(count=inserted)
