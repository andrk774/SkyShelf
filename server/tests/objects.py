"""Use only the integration database in this test. No permanent writes."""
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4
from unittest.mock import patch
import os
import asyncio
from server import media_store, library
from server.auth import db


async def fetch(meta):
    response = library.download(meta['id'],user={'id':meta['owner']})
    return b''.join([block async for block in response.body_iterator])


with TemporaryDirectory() as root, patch.dict(os.environ, SKY_MEDIA_DIR=root), db() as conn:
    # Use a temporary table shadowing the actual data and the production trigger.
    conn.execute('CREATE TEMP TABLE files (LIKE public.files INCLUDING ALL)')
    conn.execute('CREATE TEMP TABLE file_chunks (LIKE public.file_chunks INCLUDING ALL)')
    conn.execute('CREATE TEMP TABLE retired_objects (LIKE public.retired_objects INCLUDING ALL)')
    conn.execute('CREATE TRIGGER file_retire AFTER DELETE ON files FOR EACH ROW EXECUTE FUNCTION retire_object()')
    from contextlib import nullcontext
    def temp_db():
        return nullcontext(conn)
    obj = b'original' * 85000
    sha = sha256(obj).hexdigest()
    file_id = uuid4()
    args = (file_id,uuid4(),len(obj),sha)
    conn.execute("""INSERT INTO files (id,owner,kind,size,sha256,name,mime)
        VALUES (%s,%s,'media',%s,%s,'file.mp4','video/mp4')""",args)
    for i in range(0,len(obj),media_store.BLOCK):
        conn.execute('INSERT INTO file_chunks VALUES (%s,%s,%s)', (file_id,i//media_store.BLOCK,obj[i:i+media_store.BLOCK]))
    row = conn.execute('SELECT * FROM files').fetchone()
    media_store.promote(conn,row)
    media_store.promote(conn,row)
    path = Path(root) / media_store.key(row)
    assert path.read_bytes() == obj
    with patch.object(library,'db',temp_db), patch.object(media_store,'db',temp_db):
        # Changing the fallback in this isolated database distinguishes both paths.
        conn.execute("UPDATE file_chunks SET data=%s WHERE seq=0",(b'bad',))
        assert asyncio.run(fetch(row)) == obj
        conn.execute("UPDATE file_chunks SET data=%s WHERE seq=0",(obj[:media_store.BLOCK],))
        path.write_bytes(b'!' * len(obj))
        assert asyncio.run(fetch(row)) == obj
        try:
            media_store.promote(conn,row)
            raise AssertionError('Damaged object accepted')
        except ValueError:
            pass
        conn.execute('DELETE FROM files')
        media_store.retired(False)
        assert path.exists()
        media_store.retired(True)
        assert not path.exists()
    print('OK · external primary, fallback, damaged object and retirement')
