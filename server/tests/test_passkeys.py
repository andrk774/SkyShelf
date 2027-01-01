"""WebAuthn on a single-use PostgreSQL cluster and Chromium's virtual authenticator."""
import os
import base64
import json
from pathlib import Path
import secrets
import shutil
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit

try:
    import pgserver
    import webauthn
    from fastapi.testclient import TestClient
    from playwright.sync_api import sync_playwright
    from server import auth, passkeys
    from server.main import app
except ModuleNotFoundError as exc:
    raise unittest.SkipTest('Тест WebAuthn требует дополнительных зависимостей') from exc

SITE = 'https://hub.example.test:8443'
ORIGIN = {'origin': SITE}
CHROME = os.environ.get('CHROMIUM') or shutil.which('chromium')


class Passkeys(unittest.TestCase):
    def test_configuration(self):
        with patch.dict(os.environ, SKY_WEBAUTHN_ORIGIN=SITE):
            self.assertEqual(passkeys.site(), (SITE, 'hub.example.test'))
            for invalid in ['', 'http://hub.example.test', 'https://192.0.2.1', SITE+'/', SITE+'#x',
                            'https://name@hub.example.test', 'https://hub.example.test:0', SITE+'?x=1']:
                os.environ['SKY_WEBAUTHN_ORIGIN'] = invalid
                self.assertIsNone(passkeys.site())
                self.assertEqual(TestClient(app).post('/api/passkeys/login',headers=ORIGIN).status_code,404)

    @unittest.skipUnless(CHROME, 'Нужен Chromium')
    def test_real_ceremony(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        pg = pgserver.get_server(Path(tmp.name)/'db', cleanup_mode='stop')
        self.addCleanup(pg.cleanup)
        invite = secrets.token_urlsafe(24)
        password = secrets.token_urlsafe(20)
        with patch.dict(os.environ, SKY_WEBAUTHN_ORIGIN=SITE, DATABASE_URL=pg.get_uri(),
                        SKY_BOOTSTRAP=invite), TestClient(app, base_url=SITE) as client:
            request = dict(username='skytest',password=password)
            login = client.post('/api/register',json=dict(request,invite=invite)).json()
            tok = dict(ORIGIN,authorization='Bearer '+login['token'])
            other = client.post('/api/login',json=request).json()
            alt = dict(ORIGIN,authorization='Bearer '+other['token'])
            def post(path, body, code=200, headers=ORIGIN):
                r = client.post('/api/passkeys/'+path,json=body,headers=headers)
                self.assertEqual(r.status_code, code, (path,r.status_code))
                return r.json()
            post('login',{},403,{})
            post('login',{},403,{'origin':'https://elsewhere.example.test'})
            post('enroll',{'password':password},401)
            post('enroll',{'password':password+'x'},403,tok)
            expired = post('login',{})
            with auth.db() as db:
                db.execute("UPDATE passkey_challenges SET expires_at=now()-interval '1 second'")
            post('login/finish',dict(challenge=expired['challenge'],credential={}),400)
            with sync_playwright() as driver:
                browser = driver.chromium.launch(executable_path=CHROME, headless=True)
                page = browser.new_page()
                page.set_default_timeout(9000)
                session = page.context.new_cdp_session(page)
                session.send('WebAuthn.enable')
                session.send('WebAuthn.addVirtualAuthenticator', {'options': {
                    'protocol':'ctap2', 'transport':'internal', 'hasResidentKey':True,
                    'hasUserVerification':True, 'isUserVerified':True,
                    'automaticPresenceSimulation':True}})
                def serve(route):
                    req = route.request
                    if not req.url.startswith(SITE+'/'):
                        route.abort()
                        return
                    headers = {k:v for k,v in req.all_headers().items() if k in
                               ('authorization','origin','content-type','sec-fetch-site','x-sky-confirmation')}
                    result = client.request(req.method,urlsplit(req.url).path,
                                            headers=headers,content=req.post_data_buffer)
                    route.fulfill(status=result.status_code,body=result.content,
                                  content_type=result.headers.get('content-type','application/json'))
                page.route('**/*',serve)
                page.add_init_script("window.WebSocket=class {close(){} send(){}}")
                page.goto(SITE+'/')
                page.locator('#passkeyLogin').wait_for()
                def create():
                    options = post('enroll',dict(password=password),headers=tok)
                    self.assertEqual(options['authenticatorSelection']['userVerification'],'required')
                    credential = page.evaluate("""async options=>(await navigator.credentials.create({
                       publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)})).toJSON()""",options)
                    return dict(challenge=options['challenge'], credential=credential)
                def assertion():
                    options = post('login',{})
                    credential = page.evaluate("""async options=>(await navigator.credentials.get({
                       publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)})).toJSON()""",options)
                    return dict(challenge=options['challenge'],credential=credential)
                registration = create()
                post('enroll/finish',registration,400,alt)
                post('enroll/finish',registration,200,tok)
                post('enroll/finish',registration,400,tok)
                invalid = assertion()
                response = invalid['credential']['response']
                old = response['signature']
                response['signature'] = 'AAAA'
                post('login/finish',invalid,400)
                response['signature'] = old
                post('login/finish',invalid,400)
                success = assertion()
                self.assertEqual(post('login/finish',success)['user']['id'],login['user']['id'])
                post('login/finish',success,400)
                # Separate verification batches, each within the same traffic limit.
                auth._attempts.clear()
                denial = client.post('/api/invites',json={},headers={'authorization':tok['authorization']})
                self.assertEqual(denial.status_code,403)
                issued = client.post('/api/invites',json={},headers=tok)
                self.assertEqual(issued.status_code,428)
                options = issued.json()['detail']['confirmation']
                with auth.db() as db:
                    self.assertEqual(db.execute("SELECT count(*) AS n FROM invitations").fetchone()['n'],0)
                proof = page.evaluate('async options=>await skyPasskeys.confirm(options)',options)
                confirmed = {**tok,'x-sky-confirmation':proof}
                def invite_status(h,body):
                    return client.post('/api/invites',json=body,headers=h).status_code
                self.assertEqual(invite_status({**alt,'x-sky-confirmation':proof},{}),400)
                self.assertEqual(invite_status(confirmed,{'different':True}),400)
                self.assertEqual(client.post('/api/personal/export',json={'password':password},
                                             headers=confirmed).status_code,400)
                post('login/finish',json.loads(base64.b64decode(proof)),400)
                self.assertEqual(invite_status(confirmed,{}),200)
                self.assertEqual(invite_status(confirmed,{}),400)
                with auth.db() as db:
                    self.assertEqual(db.execute("SELECT count(*) AS n FROM invitations").fetchone()['n'],1)
                for method, endpoint in [('PATCH','users/'+login['user']['id']),
                                         ('DELETE','sessions/'+login['user']['id']),
                                         ('POST','personal/deletion'),('POST','handoffs'),
                                         ('POST','flights/'+('a'*64)+'/observers')]:
                    self.assertEqual(client.request(method,'/api/'+endpoint,json={},headers=tok).status_code,428)
                auth._attempts.clear()
                # Trigger the real panel handlers, including the passwordless gate.
                page.click('#passkeyLogin')
                page.locator('#workspace').wait_for()
                page.click('#profile')
                page.click('[data-do=passkeys]')
                page.locator('[data-key-id]').wait_for()
                page.click('[data-key-id]')
                page.fill('#revokePassword', password)
                page.click('#modal button[type=submit]')
                page.locator('#modal').wait_for(state='hidden')
                self.assertEqual(client.get('/api/passkeys',headers=tok).json(),[])
                post('login/finish',assertion(),400)
                self.assertEqual(invite_status(tok,{}),200)
                browser.close()
