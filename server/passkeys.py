"""Optional, discoverable WebAuthn credentials for the HTTPS browser panel."""
import base64
import json
import os
import re
import secrets
from urllib.parse import urlsplit
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field

from . import auth
from .models import Model

api = APIRouter(prefix='/passkeys')
INVALID = 'Не удалось подтвердить ключ. Повторите вход с новым запросом.'


def site():
    """Use a single configured, canonical origin. Never derive RP ID from proxy headers."""
    value = os.environ.get('SKY_WEBAUTHN_ORIGIN', '')
    if not value:
        return None
    try:
        parsed = urlsplit(value)
        host = parsed.hostname or ''
        port = parsed.port
        if (len(host) > 253 or '.' not in host or not re.fullmatch('[a-z]{2,63}', host.split('.')[-1])
                or any(not re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', label)
                       for label in host.split('.'))
                or port == 0 or value != 'https://' + host + (f':{port}' if port and port != 443 else '')):
            return None
    except ValueError:
        return None
    return value, host


def trusted(request: Request):
    config = site()
    if not config:
        raise HTTPException(404, 'Вход с ключом выключен.')
    if (request.headers.getlist('origin') != [config[0]]
            or request.headers.get('sec-fetch-site', 'same-origin') != 'same-origin'):
        raise HTTPException(403, 'Откройте панель по доверенному адресу.')
    auth.limit(request)
    return config


class Password(Model):
    password: str = Field(min_length=10, max_length=128)


class Result(Model):
    challenge: str = Field(pattern=r'^[A-Za-z0-9_-]{43}$')
    credential: dict


def confirm_session(conn, user, password=None):
    found = conn.execute('''SELECT a.password_hash FROM accounts a JOIN sessions s ON a.id=s.owner
        WHERE a.id=%s AND a.active AND s.id=%s AND s.expires_at>clock_timestamp() FOR UPDATE''',
                         (user['id'], user['sid'])).fetchone()
    if not found:
        raise HTTPException(401, auth.AUTH_ERROR)
    if password is not None:
        known = found['password_hash']
        if not secrets.compare_digest(known, auth.password_hash(password, known.split('.')[0])):
            raise HTTPException(403, 'Требуется текущий пароль.')


def issue(conn, origin, options, sid=None, intent=''):
    from webauthn import options_to_json
    public = json.loads(options_to_json(options))
    conn.execute('DELETE FROM passkey_challenges WHERE expires_at<=now()')
    conn.execute('INSERT INTO passkey_challenges(digest,origin,sid,intent) VALUES (%s,%s,%s,%s)',
                 (auth.digest(public['challenge']), origin, sid, intent))
    return public


def consume(origin, body, sid=None, intent=''):
    # Commit consumption independently. A malformed assertion or a later
    # database failure must never roll back a consumed challenge.
    with auth.db() as conn:
        row = conn.execute('''DELETE FROM passkey_challenges
          WHERE digest=%s AND origin=%s AND sid IS NOT DISTINCT FROM %s::uuid
          AND intent=%s AND expires_at>clock_timestamp() RETURNING 1''',
                           (auth.digest(body.challenge), origin, sid, intent)).fetchone()
    if not row:
        raise HTTPException(400, INVALID)


def ceremony(body, config):
    from webauthn.helpers import base64url_to_bytes
    try:
        data = body.credential
        raw = data['rawId']
        client = json.loads(base64url_to_bytes(data['response']['clientDataJSON']))
        if (data['type'] != 'public-key' or data['id'] != raw or
                not re.fullmatch(r'[A-Za-z0-9_-]{1,1364}', raw) or
                client.get('crossOrigin', False) is not False or 'topOrigin' in client or
                client['challenge'] != body.challenge):
            raise ValueError
        return dict(credential=data, expected_origin=config[0], expected_rp_id=config[1],
                    expected_challenge=base64url_to_bytes(body.challenge), require_user_verification=True)
    except (ValueError, KeyError, AttributeError, TypeError, RecursionError):
        raise HTTPException(400, INVALID) from None


@api.get('/config')
def config():
    trusted_site = site()
    return {'origin': trusted_site[0] if trusted_site else None}


@api.get('')
def listed(user=Depends(auth.current)):
    if not site():
        raise HTTPException(404)
    with auth.db() as conn:
        return conn.execute('''SELECT id,created_at,used_at FROM passkeys
            WHERE owner=%s AND origin=%s ORDER BY created_at DESC''', (user['id'], site()[0])).fetchall()


@api.post('/enroll', dependencies=[Depends(auth.access_confirmation)])
def enroll(body: Password, config=Depends(trusted), user=Depends(auth.current)):
    from webauthn import generate_registration_options
    from webauthn.helpers.structs import (AuthenticatorSelectionCriteria, PublicKeyCredentialDescriptor,
                                         UserVerificationRequirement, ResidentKeyRequirement)
    with auth.db() as conn:
        confirm_session(conn, user, body.password)
        previous = conn.execute('SELECT credential FROM passkeys WHERE owner=%s AND origin=%s',
                                (user['id'], config[0])).fetchall()
        if len(previous) >= 10:
            raise HTTPException(409, 'Удалите один из десяти сохранённых ключей.')
        options = generate_registration_options(
            rp_id=config[1], rp_name='SkyShelf', user_name=user['username'], user_id=user['id'].bytes,
            timeout=90000, challenge=secrets.token_bytes(32),
            authenticator_selection=AuthenticatorSelectionCriteria(
                resident_key=ResidentKeyRequirement.REQUIRED, require_resident_key=True,
                user_verification=UserVerificationRequirement.REQUIRED),
            exclude_credentials=[PublicKeyCredentialDescriptor(id=k['credential']) for k in previous])
        return issue(conn, config[0], options, user['sid'])


@api.post('/enroll/finish')
def bind(body: Result, config=Depends(trusted), user=Depends(auth.current)):
    from webauthn import verify_registration_response
    from webauthn.helpers import bytes_to_base64url
    consume(config[0], body, user['sid'])
    args = ceremony(body, config)
    try:
        checked = verify_registration_response(**args)
        if (bytes_to_base64url(checked.credential_id) != body.credential['rawId']
                or len(checked.credential_id) > 1023):
            raise ValueError
    except Exception:
        raise HTTPException(400, INVALID) from None
    with auth.db() as conn:
        confirm_session(conn, user)
        if not conn.execute('''INSERT INTO passkeys(owner,origin,credential,public_key,sign_count)
            SELECT %s,%s,%s,%s,%s WHERE (SELECT count(*) FROM passkeys WHERE owner=%s AND origin=%s)<10
            ON CONFLICT DO NOTHING RETURNING id''',
                            (user['id'],config[0],checked.credential_id,checked.credential_public_key,
                             checked.sign_count,user['id'],config[0])).fetchone():
            raise HTTPException(409, 'Этот ключ уже добавлен или достигнут лимит.')
        auth.audit(conn, user, 'Добавлен ключ доступа', user['username'])
    return {'ok': True}


@api.post('/login')
def begin(config=Depends(trusted)):
    from webauthn import generate_authentication_options
    from webauthn.helpers.structs import UserVerificationRequirement
    options = generate_authentication_options(rp_id=config[1], timeout=90000,
        challenge=secrets.token_bytes(32), user_verification=UserVerificationRequirement.REQUIRED)
    with auth.db() as conn:
        return issue(conn, config[0], options)


@api.post('/login/finish')
def login(body: Result, config=Depends(trusted)):
    return assertion(body, config)


def assertion(body, config, actor=None, intent=''):
    from webauthn import verify_authentication_response
    from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
    consume(config[0], body, actor['sid'] if actor else None, intent)
    args = ceremony(body, config)
    try:
        key = base64url_to_bytes(body.credential['rawId'])
    except ValueError:
        raise HTTPException(400, INVALID) from None
    with auth.db() as conn:
        user = conn.execute('''SELECT a.id,a.username,a.admin,a.active,k.public_key,k.sign_count
            FROM passkeys k JOIN accounts a ON a.id=k.owner WHERE k.credential=%s
            AND k.origin=%s AND a.active FOR UPDATE''', (key,config[0])).fetchone()
        if (not user or (actor and actor['id'] != user['id']) or
                body.credential['response'].get('userHandle') != bytes_to_base64url(user['id'].bytes)):
            raise HTTPException(400, INVALID)
        try:
            checked = verify_authentication_response(**args,credential_public_key=user['public_key'],
                                                     credential_current_sign_count=user['sign_count'])
        except Exception:
            raise HTTPException(400, INVALID) from None
        conn.execute('UPDATE passkeys SET sign_count=%s,used_at=now() WHERE credential=%s',
                     (checked.new_sign_count,key))
        if actor:
            confirm_session(conn, actor)
            return
        return auth.session(conn, user, 'Браузер SkyShelf · ключ доступа')


def confirm_access(request, actor, raw):
    # Clients without a registered credential keep their existing API.
    # Check the account server-side, even when the caller omits Origin.
    config = site()
    if not config:
        return
    with auth.db() as conn:
        keys = conn.execute('SELECT credential FROM passkeys WHERE owner=%s AND origin=%s',
                            (actor['id'], config[0])).fetchall()
    if not keys:
        return
    trusted(request)
    if len(raw)>65536:
        raise HTTPException(413, 'Запрос слишком велик.')
    try:
        fields = json.loads(raw or b'{}')
        if not isinstance(fields, dict):
            raise ValueError
        # Existing password checks remain mandatory. Never persist a password
        # fingerprint with a pending challenge.
        fields.pop('password', None)
        intent = auth.digest(json.dumps([request.method, request.url.path, request.url.query, fields],
                                        sort_keys=True,allow_nan=False))
    except (ValueError, RecursionError):
        raise HTTPException(422, 'Проверьте данные операции.') from None
    proof = request.headers.get('x-sky-confirmation')
    if not proof:
        from webauthn import generate_authentication_options
        from webauthn.helpers.structs import UserVerificationRequirement, PublicKeyCredentialDescriptor
        options = generate_authentication_options(
            rp_id=config[1], timeout=90000, challenge=secrets.token_bytes(32),
            allow_credentials=[PublicKeyCredentialDescriptor(id=k['credential']) for k in keys],
            user_verification=UserVerificationRequirement.REQUIRED)
        with auth.db() as conn:
            confirm_session(conn, actor)
            public = issue(conn, config[0], options, actor['sid'], intent)
        raise HTTPException(428, {'confirmation': public})
    if len(proof)>8192:
        raise HTTPException(400, INVALID)
    try:
        body = Result.model_validate_json(base64.b64decode(proof, validate=True))
    except (ValueError, RecursionError):
        raise HTTPException(400, INVALID) from None
    assertion(body, config, actor, intent)


@api.post('/{key_id}/revoke', dependencies=[Depends(auth.access_confirmation)])
def revoke(key_id: UUID, body: Password, config=Depends(trusted), user=Depends(auth.current)):
    with auth.db() as conn:
        confirm_session(conn, user, body.password)
        if not conn.execute('DELETE FROM passkeys WHERE id=%s AND owner=%s AND origin=%s',
                            (key_id,user['id'],config[0])).rowcount:
            raise HTTPException(404, 'Ключ не найден.')
        auth.audit(conn, user, 'Удалён ключ доступа', user['username'])
    return {'ok': True}
