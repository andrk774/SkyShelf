"""Flight metadata versions and logical workspaces inside one Hub account."""
import re
from typing import Literal
from uuid import UUID

from fastapi import Header, HTTPException
from pydantic import Field

from .models import Model

Space = Literal['family', 'work']


def workspace(x_sky_workspace: Space = Header('family')):
    return x_sky_workspace


class Move(Model):
    resource: Literal['flights', 'routes', 'files']
    key: str = Field(min_length=1,max_length=64)
    source: Space
    target: Space

    def identifier(self):
        if self.resource == 'flights':
            return self.key
        try:
            return UUID(self.key)
        except ValueError:
            raise HTTPException(422, 'Проверьте идентификатор') from None


class TimeZone(Model):
    zone: str | None = Field(default=None,max_length=64)


def validate_zone(conn, zone):
    if zone is None:
        return
    if not re.fullmatch(r'[a-zA-Z][a-zA-Z0-9_+/-]{0,63}',zone) or not conn.execute(
            'SELECT 1 FROM pg_timezone_names WHERE name=%s',(zone,)).fetchone():
        raise HTTPException(422,'Укажите часовой пояс из базы IANA, например Asia/Yekaterinburg')


def record_version(conn, user, key, row, zone, conflict=False):
    session=conn.execute('SELECT device,source_zone FROM sessions WHERE id=%s AND owner=%s',
                         (user['sid'],user['id'])).fetchone()
    if not session:
        raise HTTPException(401)
    # A phone may have a newer IANA database. Never discard its flight for that.
    try:
        validate_zone(conn,zone)
    except HTTPException:
        zone=None
    source=zone or session['source_zone']
    # A repeated stale request from the same device should not duplicate its draft.
    if conflict and conn.execute("""SELECT 1 FROM flight_versions WHERE owner=%s AND flight=%s
            AND conflict AND revision=%s AND name=%s AND note=%s AND device=%s
            AND source_zone IS NOT DISTINCT FROM %s LIMIT 1""",
            (user['id'],key,row['revision'],row['name'],row['note'],session['device'],source)).fetchone():
        return
    conn.execute("""INSERT INTO flight_versions(owner,flight,revision,conflict,name,note,author,device,source_zone)
        VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
        (user['id'],key,row['revision'],conflict,row['name'],row['note'],user['username'],session['device'],source))
