#!/usr/bin/env python3
"""#951. Run current Hub.java against a fresh archived 1.1.1 HTTPS server.

Linux, Python 3.12+, dependencies from server/requirements.txt, openssl, git,
PostgreSQL binaries, JDK 17+, and an org.json jar. Run as a non-root user.
python3 -B tests/previous-server.py --json-jar /path/to/json.jar

All credentials, certificates, files and the temporary cluster live only for
this run. Never use an existing DATABASE_URL or a user-selected endpoint.
"""
import argparse
from contextlib import contextmanager
import hashlib
import http.client
import json
import os
from pathlib import Path
import secrets
import socket
import ssl
import subprocess
import sys
import tarfile
import tempfile
import time


ROOT = Path(__file__).resolve().parents[1]
HUB = ROOT/'app/src/main/java/app/skyshelf/Hub.java'
OLD = 'c8424baf516ed381d1d5602118ac40633e36521e'

# Only the Android provider is replaced. The HTTPS stack, native Hub class,
# JSON parser, fallback logic and both upload/download digest checks are real.
STUBS = {
'android/net/Uri': """
package android.net;
public class Uri { public String getScheme() { return "content"; } }
""",
'android/database/Cursor': """
package android.database;
public class Cursor implements AutoCloseable {
    private final long length;
    public Cursor(long length) { this.length=length; }
    public boolean moveToFirst() { return true; }
    public boolean isNull(int column) { return false; }
    public String getString(int column) { return "test.bin"; }
    public long getLong(int column) { return length; }
    public void close() {}
}
""",
'android/provider/OpenableColumns': """
package android.provider;
public final class OpenableColumns {
    public static final String DISPLAY_NAME="name", SIZE="size";
}
""",
'android/os/SystemClock': """
package android.os;
public final class SystemClock {
    public static long elapsedRealtime() { return System.nanoTime()/1000000; }
    public static void sleep(long duration) { throw new AssertionError("unexpected throttle"); }
}
""",
'android/os/ParcelFileDescriptor': """
package android.os;
import java.io.*;
public class ParcelFileDescriptor implements AutoCloseable {
    public long getStatSize() { return new File("copy.bin").length(); }
    public void close() {}
    public static class AutoCloseOutputStream extends FileOutputStream {
        public AutoCloseOutputStream(ParcelFileDescriptor descriptor) throws IOException {
            super("copy.bin");
        }
    }
}
""",
'android/content/ContentResolver': """
package android.content;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.*;
public class ContentResolver {
    public final byte[] source="SkyShelf HTTPS old-server fixture".getBytes(java.nio.charset.StandardCharsets.UTF_8);
    public Cursor query(Uri uri,String[] fields,String where,String[] args,String order) {
        return new Cursor(source.length);
    }
    public InputStream openInputStream(Uri uri) { return new ByteArrayInputStream(source); }
    public ParcelFileDescriptor openFileDescriptor(Uri uri,String mode) { return new ParcelFileDescriptor(); }
    public String getType(Uri uri) { return "application/octet-stream"; }
}
""",
'app/skyshelf/Check': r"""
package app.skyshelf;
import android.content.ContentResolver;
import android.net.Uri;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyStore;
import java.security.cert.CertificateFactory;
import java.util.Arrays;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManagerFactory;
import org.json.*;

public class Check {
    private static final ContentResolver files = new ContentResolver();
    private static final Hub hub = new Hub(files);

    private static JSONObject call(String operation,JSONObject payload) throws Exception {
        var result = new JSONObject(hub.run(operation,payload.toString(),new Uri()));
        if (result.has("error")) throw new AssertionError(operation+": "+result.getString("error"));
        return result;
    }
    public static void main(String[] args) throws Exception {
        var trust = KeyStore.getInstance(KeyStore.getDefaultType());
        trust.load(null,null);
        try (var input = Files.newInputStream(Path.of("server.pem"))) {
            trust.setCertificateEntry("one-run",CertificateFactory.getInstance("X.509").generateCertificate(input));
        }
        var tm = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        tm.init(trust);
        var tls = SSLContext.getInstance("TLS");
        tls.init(null,tm.getTrustManagers(),null);
        SSLContext.setDefault(tls);
        var login = new JSONObject().put("username","pilot").put("password",System.getenv("TEST_PASSWORD"))
                                    .put("origin",args[0]);
        var user = call("login",login);
        assert user.getBoolean("signed");
        assert !user.has("token") && !user.getJSONObject("data").has("token");
        var empty = new JSONObject();
        assert call("flights",empty).getJSONArray("data").length()==0;

        var flight = new JSONObject().put("name","Журнал совместимости")
                     .put("rows",new JSONArray("[[1000,55.1,60.2,10,6,91,null,14,8,-10]]"));
        var id = call("push",flight).getJSONObject("data").getString("id");
        assert call("push",flight).getJSONObject("data").getString("id").equals(id);
        assert call("flights",empty).getJSONArray("data").length()==1;
        var pulled = call("pull",new JSONObject().put("id",id)).getJSONObject("data");
        assert pulled.getJSONArray("rows").toString().equals(flight.getJSONArray("rows").toString());
        assert pulled.getString("name").equals(flight.getString("name"));
        assert call("routes",empty).getJSONArray("data").getJSONObject(0).getString("name").equals("demo");
        System.out.println("OK · Hub.java · login, push twice, single flight, pull, routes");

        var file = call("upload",new JSONObject().put("kind","firmware")).getJSONObject("data");
        var oldList = call("files",empty).getJSONArray("data");
        assert oldList.length()==1;
        assert file.getString("id").equals(oldList.getJSONObject(0).getString("id"));
        call("download",file);
        assert Arrays.equals(files.source,Files.readAllBytes(Path.of("copy.bin")));
        System.out.println("OK · /uploads 404 → legacy multipart → list → download · same bytes");

        for (var op : new String[]{"preferences","saveSettings"}) {
            var result = new JSONObject(hub.run(op,"{}",null));
            assert result.getBoolean("signed") && !result.getBoolean("retry");
            String warning = result.getString("error");
            assert warning.contains("обновите сервер") && warning.contains("1.2") : warning;
            System.out.println(op+" · "+warning);
        }
        assert call("flights",empty).getJSONArray("data").length()==1;
        assert !call("logout",empty).getBoolean("signed");
        hub.close();
        System.out.println("OK · unsupported operations preserve session, logout");
    }
}
"""
}


def available_port():
    while True:
        sock = socket.socket()
        sock.bind(('127.0.0.1',0))
        if sock.getsockname()[1] not in (55379,18962):
            return sock
        sock.close()


def invoke(work, env, *args, **options):
    return subprocess.run(args, cwd=work,env=env,timeout=90,check=True,**options)


def extract(work, revision):
    source = subprocess.check_output(['git','rev-parse','--verify','--end-of-options',revision+'^{commit}'],
                                     cwd=ROOT,text=True).strip()
    if source != OLD:
        raise SystemExit('Expected the archived 1.1.1 commit. Run without --revision.')
    with tempfile.TemporaryFile(dir=work) as archive:
        subprocess.run(['git','archive',source,'server','app/src/main/assets/core.js',
                        'app/src/main/assets/drone.svg'],cwd=ROOT,check=True,stdout=archive)
        archive.seek(0)
        with tarfile.open(fileobj=archive) as tar:
            tar.extractall(work,filter='data')
    print('Server',source,'· current Hub.java SHA-256',hashlib.sha256(HUB.read_bytes()).hexdigest(),flush=True)


def compile_client(work, env, jar):
    stubs = []
    for name, text in STUBS.items():
        path = work/(name+'.java')
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_text(text,encoding='utf-8')
        stubs.append(path)
    invoke(work,env,'javac','--release','17','-encoding','UTF-8','-cp',jar,'-d',work,*stubs,HUB)


@contextmanager
def cluster(work, env):
    # Local socket inside a freshly allocated private directory. TCP is disabled.
    data = work/'db'
    with available_port() as port:
        pg = str(port.getsockname()[1])
    env.update(PGHOST=str(work),PGPORT=pg,PGDATABASE='postgres',POSTGRES_USER='postgres',
               PGUSER='skyshelf',SKY_PASSWORD=secrets.token_hex(32))
    invoke(work,env,'initdb','-D',data,'-U','postgres','--auth-local=trust','--auth-host=reject',
           '--encoding=UTF8','--locale=C',stdout=subprocess.DEVNULL)
    invoke(work,env,'pg_ctl','-D',data,'-l',work/'postgres.log','-o',
           f"-k {work} -p {pg} -c listen_addresses='' -c shared_buffers=16MB",'-w','start')
    try:
        invoke(work,env,'sh','server/init-db.sh',stdout=subprocess.DEVNULL)
        env['PGDATABASE']='skyshelf'
        role = invoke(work,env,'psql','-X','-Atc',
                      'SELECT rolsuper FROM pg_roles WHERE rolname=current_user',
                      stdout=subprocess.PIPE).stdout.strip()
        if role != b'f':
            raise RuntimeError('Expected restricted database role')
        print('OK · PostgreSQL private socket',pg,'· restricted role · TCP disabled',flush=True)
        yield
    finally:
        invoke(work,env,'pg_ctl','-D',data,'-m','fast','-w','stop')


def check_api(port,work,env):
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    tls.load_verify_locations(cafile=str(work/'server.pem'))
    token = None

    def api(path, body=None, status=200):
        client = http.client.HTTPSConnection('127.0.0.1',port,context=tls,timeout=5)
        headers = {'Content-Type':'application/json'}
        if token is not None:
            headers['Authorization'] = 'Bearer '+token
        try:
            client.request('POST' if body is not None else 'GET',path,
                           json.dumps(body).encode() if body is not None else None,headers)
            response = client.getresponse()
            if response.status != status:
                raise AssertionError(f'{path} HTTP {response.status}, expected {status}')
            return json.loads(response.read())
        finally:
            client.close()

    for _ in range(100):
        try:
            health = api('/health')
            break
        except OSError:
            time.sleep(.1)
    else:
        raise RuntimeError('Previous server failed to start')
    if health.get('version')!='1.1.1' or not health.get('ok'):
        raise RuntimeError('Unexpected server version')
    credentials = dict(username='pilot',password=env['TEST_PASSWORD'],invite=env['SKY_BOOTSTRAP'])
    token = api('/api/register',credentials)['token']
    api('/api/routes',dict(name='demo',points=[dict(lat=1,lon=1),dict(lat=2,lon=2)]))
    for path,body in [('uploads',{}),('preferences',None),('operations',None),('reports',None)]:
        api('/api/'+path,body,404)
    api('/api/logout',{})
    print('OK · 1.1.1 live HTTPS · register/routes · uploads/preferences/operations/reports absent',flush=True)


def test(work,env,jar):
    compile_client(work,env,jar)
    invoke(work,env,'openssl','req','-x509','-newkey','rsa:2048','-nodes','-keyout','server.key',
           '-out','server.pem','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1',
           stderr=subprocess.DEVNULL)
    env['SKY_BOOTSTRAP']=secrets.token_hex(32)
    env['TEST_PASSWORD']=secrets.token_hex(24)
    with cluster(work,env),available_port() as sock:
        port = sock.getsockname()[1]
        fd = sock.fileno()
        # Pre-bind loopback before spawn, eliminating any race with another service.
        proc = subprocess.Popen([sys.executable,'-B','-m','uvicorn','server.main:app','--fd',str(fd),
                                 '--ssl-keyfile','server.key','--ssl-certfile','server.pem',
                                 '--no-access-log','--log-level','warning'],pass_fds=(fd,),cwd=work,env=env)
        try:
            check_api(port,work,env)
            client = dict(PATH=env['PATH'],TEST_PASSWORD=env['TEST_PASSWORD'],LANG='C.UTF-8')
            invoke(work,client,'java','-ea','-cp',os.pathsep.join((str(work),str(jar))),
                   'app.skyshelf.Check',f'https://127.0.0.1:{port}')
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=8)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--json-jar',type=Path,required=True)
    args.add_argument('--scratch',type=Path)
    args.add_argument('--revision',default=OLD)
    opts = args.parse_args()
    with tempfile.TemporaryDirectory(prefix='oldapi-',dir=opts.scratch) as name:
        work = Path(name).resolve()
        if any(ch not in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-./' for ch in str(work)):
            raise SystemExit('Choose a simple scratch path without spaces')
        env = dict(PATH=os.environ['PATH'],HOME=str(work),TMPDIR=str(work),LANG='C.UTF-8',
                   PYTHONDONTWRITEBYTECODE='1',PYTHONPATH=os.environ.get('PYTHONPATH',''))
        extract(work,opts.revision)
        test(work,env,opts.json_jar.resolve(strict=True))


if __name__=='__main__':
    main()

