"""SkyShelf Server. Only the static interface and account entry points are public."""
import asyncio
from contextlib import asynccontextmanager
from pathlib import Path

import psycopg
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import auth, library

BASE = Path(__file__).resolve().parent
ASSETS = BASE.parent / 'app/src/main/assets'


@asynccontextmanager
async def lifespan(app):
    await run_in_threadpool(auth.setup)
    yield


app = FastAPI(title='SkyShelf Server',version='1.1.1',lifespan=lifespan,
              docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(auth.api,prefix='/api')
app.include_router(library.api,prefix='/api')
app.mount('/static',StaticFiles(directory=BASE/'static'),name='static')


class Limits:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            return await self.app(scope,receive,send)
        remaining = library.MAX_BYTES + 65536 if scope['path']=='/api/files' else 2*1024*1024
        headers = dict(scope['headers'])
        if int(headers.get(b'content-length', b'0')) > remaining:
            return await JSONResponse({'detail':'Запрос слишком велик'},413)(scope,receive,send)

        async def read():
            nonlocal remaining
            message = await receive()
            remaining -= len(message.get('body',b''))
            if remaining < 0:
                raise HTTPException(413,'Запрос слишком велик')
            return message

        async def write(message):
            if message['type']=='http.response.start':
                message.setdefault('headers',[]).extend([
                    (b'cache-control',b'no-store'),
                    (b'x-content-type-options',b'nosniff'),
                    (b'referrer-policy',b'no-referrer'),
                    (b'content-security-policy',b"default-src 'self'; img-src 'self' blob: data:; "
                     b"media-src 'self' blob:; connect-src 'self' wss: ws:; style-src 'self' 'unsafe-inline'; "
                     b"frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'")])
            await send(message)
        await self.app(scope, read, write)


app.add_middleware(Limits)


@app.exception_handler(RequestValidationError)
async def validation(request: Request, error):
    # Do not echo credentials, invitation codes or flight samples into the response.
    return JSONResponse({'detail':'Проверьте формат данных и допустимые значения.'},422)


@app.exception_handler(psycopg.Error)
async def unavailable(request: Request, error):
    return JSONResponse({'detail':'База данных временно недоступна.'},503)


@app.get('/')
def index():
    return FileResponse(BASE/'static/index.html')


@app.get('/core.js')
def core():
    return FileResponse(ASSETS/'core.js',media_type='application/javascript')


@app.get('/drone.svg')
def drone():
    return FileResponse(ASSETS/'drone.svg',media_type='image/svg+xml')


@app.get('/health')
def health():
    with auth.db() as conn:
        conn.execute('SELECT 1 FROM accounts LIMIT 1')
    return {'ok':True,'version':'1.1.1'}


def state(token):
    with auth.db() as conn:
        return auth.lookup(conn,token)


@app.websocket('/api/events')
async def events(ws: WebSocket):
    # Credentials never go in a URL. Notifications carry no user data.
    await ws.accept()
    try:
        first = await asyncio.wait_for(ws.receive_json(),timeout=8)
        token = first.get('token') if isinstance(first,dict) else None
        old = await run_in_threadpool(state, token) if isinstance(token,str) else None
        if not old:
            await ws.close(4401)
            return
        await ws.send_json({'type':'ready'})
        while True:
            try:
                incoming = await asyncio.wait_for(ws.receive(),timeout=1.5)
                if incoming['type']=='websocket.disconnect':
                    return
                # This is a receive-only feed. Limit refresh rate even with a chatty client.
                await asyncio.sleep(1.5)
            except asyncio.TimeoutError:
                pass
            fresh = await run_in_threadpool(state,token)
            if not fresh:
                await ws.close(4401)
                return
            for name in ('flights','files','routes','users'):
                if old[name]!=fresh[name]:
                    await ws.send_json({'type':'changed','resource':name})
            old = fresh
    except (WebSocketDisconnect, OSError):
        pass
    except (asyncio.TimeoutError,ValueError,KeyError,TypeError):
        await ws.close(4400)
    except psycopg.Error:
        await ws.close(1013)
