"""Serve selected SkyShelf media from a private content-addressed volume.

PostgreSQL retains a recovery copy for dumps. The server never exposes an
object key or accepts a path from an HTTP client.
"""
import argparse
from hashlib import sha256
import os
from pathlib import Path
import tempfile
from uuid import UUID
import re

from .auth import db

BLOCK = 524288


def key(meta):
    digest = meta['sha256']
    if not re.fullmatch('[0-9a-f]{64}', digest) or meta['kind'] != 'media':
        raise ValueError('Invalid media record')
    return Path(str(UUID(str(meta['owner']))), str(UUID(str(meta['id']))), digest)


def directory():
    root = Path(os.environ['SKY_MEDIA_DIR'])
    if not root.is_absolute() or root.resolve() != root or not root.is_dir():
        raise ValueError('Set SKY_MEDIA_DIR to a private directory without links')
    return root


def checked(meta):
    target = directory() / key(meta)
    if target.resolve() != target or not target.is_file() or target.stat().st_size != meta['size']:
        raise ValueError('Object unavailable')
    stream = target.open('rb')
    try:
        h = sha256()
        while part := stream.read(BLOCK):
            h.update(part)
        if h.hexdigest() != meta['sha256']:
            raise ValueError('Object checksum mismatch')
        stream.seek(0)
        return stream
    except BaseException:
        stream.close()
        raise


def read_primary(meta):
    if meta.get('object_sha') != meta['sha256'] or not os.getenv('SKY_MEDIA_DIR'):
        return None
    try:
        return checked(meta)
    except (OSError, ValueError, RuntimeError):
        return None  # A restored database can run without the external volume.


def promote(conn, meta):
    # Lock is held until the pointer is committed. An orphan on disk can be
    # safely reused on retry. An existing object is never overwritten.
    path = directory() / key(meta)
    if path.resolve() != path:
        raise ValueError('Object path contains a link')
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if not path.exists():
        h, size = sha256(), 0
        with tempfile.NamedTemporaryFile(dir=path.parent) as out:
            with conn.cursor(name='media_stream') as cur:
                cur.itersize = 1
                cur.execute('SELECT seq,data FROM file_chunks WHERE file_id=%s ORDER BY seq', (meta['id'],))
                for i, row in enumerate(cur):
                    if i != row['seq']:
                        raise ValueError('Missing chunk')
                    part = bytes(row['data'])
                    h.update(part)
                    size += out.write(part)
            if size != meta['size'] or h.hexdigest() != meta['sha256']:
                raise ValueError('PostgreSQL copy does not match metadata')
            out.flush()
            os.fsync(out.fileno())
            try:
                os.link(out.name, path)
            except FileExistsError:
                pass
    with checked(meta):
        conn.execute('UPDATE files SET object_sha=sha256 WHERE id=%s AND owner=%s',
                     (meta['id'],meta['owner']))


def retired(apply):
    # Delete only media explicitly retired by this database. Never infer the
    # status of other objects from directory listings, e.g. after a restore.
    with db() as conn:
        rows=conn.execute("""SELECT owner,id,sha256,'media' AS kind FROM retired_objects
            WHERE NOT EXISTS (SELECT 1 FROM files f WHERE f.id=retired_objects.id)
            FOR UPDATE""").fetchall()
        for meta in rows:
            path = directory() / key(meta)
            if path.resolve() != path:
                raise ValueError('Invalid media location')
            if apply:
                path.unlink(missing_ok=True)
                conn.execute('DELETE FROM retired_objects WHERE id=%s', (meta['id'],))
            print('Removed' if apply else 'Retired', meta['id'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--min-mib', type=int, default=100)
    parser.add_argument('--id', type=UUID)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--retired', action='store_true')
    args = parser.parse_args()
    if args.retired:
        if args.id is not None or args.min_mib != 100:
            parser.error('Use --retired separately')
        return retired(args.apply)
    if args.min_mib < 0:
        parser.error('Negative threshold')
    directory()
    with db() as conn:
        ids = conn.execute("""SELECT id FROM files WHERE kind='media' AND size>=%s
            AND (%s::uuid IS NULL OR id=%s) ORDER BY id""",
            (args.min_mib * 1048576, args.id, args.id)).fetchall()
    for item in ids:
        with db() as conn:
            meta = conn.execute("""SELECT id,owner,size,kind,sha256 FROM files
                WHERE id=%s AND kind='media' FOR UPDATE""", (item['id'],)).fetchone()
            if meta:
                if args.apply:
                    promote(conn,meta)
                print('Verified' if args.apply else 'Plan', meta['id'], meta['size'])


if __name__ == '__main__':
    main()
