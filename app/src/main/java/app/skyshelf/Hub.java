package app.skyshelf;

import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;

/** Native HTTPS bridge. Only the packaged app can invoke this fixed set of operations.
 *  The bearer token stays in memory on the serial worker. No credentials reach the browser.
 */
final class Hub {
    private static final long MAX_FILE = 512L * 1024 * 1024;
    private static final int MAX_JSON = 4 * 1024 * 1024;
    private String origin, token;
    private volatile HttpsURLConnection active;
    private volatile boolean closed;
    private long serverDate;
    private final ContentResolver resolver;

    Hub(ContentResolver resolver) { this.resolver=resolver; }

    Hub forTransfer() {
        if (closed || token==null) throw new IllegalStateException();
        Hub job=new Hub(resolver);
        job.origin=origin;
        job.token=token;
        return job;
    }

    static String endpoint(String input) {
        URI u=URI.create(input.trim());
        if (!"https".equalsIgnoreCase(u.getScheme()) || u.getHost()==null || u.getRawUserInfo()!=null
            || u.getRawQuery()!=null || u.getRawFragment()!=null || u.getPort()==0 || u.getPort()>65535
            || !(u.getRawPath().isEmpty() || "/".equals(u.getRawPath())) || u.getRawAuthority().contains("%"))
            throw new IllegalArgumentException();
        return "https://"+u.getHost()+(u.getPort()==-1?"":":"+u.getPort());
    }

    void close() {
        closed=true;
        HttpsURLConnection c=active;
        if (c!=null) c.disconnect();
    }

    private static final class Rejected extends IOException {
        private static final long serialVersionUID=1L;
        final int code;
        Rejected(int code,String message) { super(message); this.code=code; }
    }

    // Return a JSON envelope. Resolve all failures to short, non-sensitive messages.
    String run(String op,String payload,Uri uri) {
        JSONObject result=new JSONObject();
        String error=null;
        boolean retry=false;
        serverDate=0;
        try {
            if (closed || payload==null || payload.length()>1024*1024) throw new IllegalArgumentException();
            result.put("data",execute(op,new JSONObject(payload),uri));
        } catch (Rejected e) {
            if (e.code==401) token=null;
            error=e.getMessage();
            if (e.code==404 && ("preferences".equals(op)||"saveSettings".equals(op)))
                error="Для переноса настроек обновите сервер SkyShelf до версии 1.2 или новее.";
            retry=e.code>=500 || e.code==429 || e.code==408;
        } catch (SSLException e) {
            error="Проверьте сертификат HTTPS, имя сервера и дату на телефоне.";
        } catch (IllegalArgumentException e) {
            error="Укажите адрес HTTPS с портом, если нужен, без пути и параметров.";
        } catch (JSONException e) {
            error="Сервер вернул данные неизвестного формата.";
        } catch (IOException | RuntimeException e) {
            retry=e instanceof IOException;
            error="Не удалось завершить обмен. Проверьте сервер, сеть и доступ к файлам.";
        } finally {
            HttpsURLConnection c=active;
            active=null;
            if (c!=null) c.disconnect();
            if ("logout".equals(op) || closed) {
                origin=null; token=null;
                if (error!=null) error="Вход сброшен на телефоне. Отзовите сеанс в веб-панели сервера.";
            }
        }
        try {
            result.put("error",error).put("retry",retry).put("serverDate",serverDate);
            result.put("signed",token!=null);
        } catch (JSONException impossible) { throw new AssertionError(impossible); }
        return result.toString();
    }

    private Object execute(String op,JSONObject p,Uri uri) throws IOException,JSONException {
        if ("login".equals(op)) {
            token=null;
            origin=endpoint(p.getString("origin"));
            JSONObject body=new JSONObject().put("username",p.getString("username"))
                .put("password",p.getString("password")).put("device","SkyShelf Android");
            JSONObject login=new JSONObject(request("/api/login",body));
            String user=login.getJSONObject("user").getString("username");
            String key=login.getString("token");
            if (!key.matches("[A-Za-z0-9_.=~-]{1,2048}")) throw new JSONException("token");
            token=key;
            return new JSONObject().put("username",user).put("origin",origin).put("events",login.optBoolean("socket_tickets",false)).put("id",login.getJSONObject("user").optString("id",""));
        }
        if (token==null) throw new Rejected(401,"Войдите в учётную запись сервера.");
        switch(op) {
            case "logout":
                request("/api/logout",new JSONObject());
                token=null;
                return true;
            case "socketTicket":
                return new JSONObject(request("/api/socket-ticket",new JSONObject()));
            case "preferences": case "saveSettings":
                return new JSONObject(request("/api/preferences","saveSettings".equals(op)?p:null));
            case "files": {
                String cursor=p.optString("after","");
                if (!cursor.isEmpty()&&!cursor.matches("[a-fA-F0-9-]{36}")) throw new JSONException("cursor");
                String page=request("/api/files?limit=25"+(cursor.isEmpty()?"":"&after="+cursor),null);
                return page.trim().startsWith("[")?new JSONArray(page):new JSONObject(page);
            }
            case "flights": case "routes":
                return new JSONArray(request("/api/"+op,null));
            case "push":
                return new JSONObject(request("/api/flights",p));
            case "edit": {
                String flight=p.getString("id");
                if (!flight.matches("[a-f0-9]{64}")) throw new JSONException("id");
                p.remove("id");
                return new JSONObject(request("/api/flights/"+flight+"/edit",p));
            }
            case "pull":
                String id=p.getString("id");
                if (!id.matches("[a-f0-9]{64}")) throw new JSONException("id");
                return new JSONObject(request("/api/flights/"+id,null));
            case "upload": case "download":
                if (uri==null || !"content".equals(uri.getScheme())) throw new Rejected(0,"Файл не выбран.");
                if ("upload".equals(op)) return upload(uri,p.getString("kind"),p.optInt("speed",0));
                download(uri,p);
                return true;
            default: throw new JSONException("op");
        }
    }

    private HttpsURLConnection open(String path) throws IOException {
        HttpsURLConnection c=(HttpsURLConnection)new URL(origin+path).openConnection();
        active=c;
        if (closed) throw new IOException();
        c.setConnectTimeout(12000);
        c.setReadTimeout(45000);
        c.setUseCaches(false);
        c.setInstanceFollowRedirects(false);
        if (token!=null) c.setRequestProperty("Authorization","Bearer "+token);
        return c;
    }

    private String request(String path,JSONObject body) throws IOException {
        HttpsURLConnection c=open(path);
        if (body!=null) {
            if (path.equals("/api/flights") || path.matches("/api/flights/[0-9a-f]{64}/edit")) {
                String zone=java.util.TimeZone.getDefault().getID();
                if (zone.matches("UTC|[A-Za-z_+-]+(/[0-9A-Za-z_+-]+){1,3}"))
                    c.setRequestProperty("X-Sky-Time-Zone",zone);
            }
            byte[] bytes=body.toString().getBytes(StandardCharsets.UTF_8);
            c.setRequestMethod("POST");
            c.setRequestProperty("Content-Type","application/json");
            c.setFixedLengthStreamingMode(bytes.length);
            c.setDoOutput(true);
            try (OutputStream out=c.getOutputStream()) { out.write(bytes); }
        }
        return read(c);
    }

    private static void check(HttpsURLConnection c) throws IOException {
        int code=c.getResponseCode();
        if (code>=200 && code<300) return;
        String message;
        switch(code) {
            case 401: message="Проверьте логин и пароль или войдите снова."; break;
            case 403: message="Доступ запрещён. Проверьте права в веб-панели."; break;
            case 404: message="Запись не найдена. Обновите список."; break;
            case 409: message="Конфликт данных. Обновите список и проверьте обе копии."; break;
            case 413: case 507: message="Превышен лимит размера файла или места на сервере."; break;
            case 400: case 415: case 422: message="Сервер отклонил формат данных."; break;
            case 429: message="Слишком много попыток. Повторите позже."; break;
            default: message="Сервер вернул ошибку HTTP "+code+".";
        }
        throw new Rejected(code,message);
    }

    private String read(HttpsURLConnection c) throws IOException {
        serverDate=c.getDate();
        check(c);
        try (InputStream in=c.getInputStream(); ByteArrayOutputStream out=new ByteArrayOutputStream()) {
            copy(in,out,MAX_JSON,null);
            return out.toString("UTF-8");
        }
    }

    private static long copy(InputStream in,OutputStream out,long limit,MessageDigest hash) throws IOException {
        long count=0;
        byte[] buffer=new byte[65536];
        for (int n; (n=in.read(buffer))!=-1;) {
            if (Thread.currentThread().isInterrupted()) throw new IOException();
            count+=n;
            if (count>limit) throw new Rejected(413,"Размер данных превышает лимит.");
            if (hash!=null) hash.update(buffer,0,n);
            out.write(buffer,0,n);
        }
        return count;
    }

    private JSONObject upload(Uri uri,String kind,int speed) throws IOException,JSONException {
        if (!"media".equals(kind) && !"firmware".equals(kind)) throw new JSONException("kind");
        String name;
        try (Cursor cursor=resolver.query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)) {
            if (cursor==null || !cursor.moveToFirst() || cursor.isNull(0)) throw new IOException();
            name=cursor.getString(0).replaceAll("[^\\p{L}\\p{N}() ._-]","_");
            if (name.length()>150) name=name.substring(name.length()-150);
            if (!cursor.isNull(1) && cursor.getLong(1)>MAX_FILE)
                throw new Rejected(413,"Выберите файл до 512 МиБ.");
        }
        String ext=name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
        if (!ext.matches("media".equals(kind)?"jpg|jpeg|png|webp|heic|mp4|mov|m4v|webm":"zip|bin"))
            throw new Rejected(415,"Этот формат не поддерживается в выбранном разделе.");
        // Hash first to locate a server-confirmed prefix even after app restart.
        MessageDigest hasher=sha256();
        long length=0;
        byte[] buffer=new byte[512*1024];
        try (InputStream in=resolver.openInputStream(uri)) {
            if(in==null) throw new IOException();
            for(int n;(n=in.read(buffer))!=-1;) {
                length+=n;
                if(length>MAX_FILE || closed)throw new IOException();
                hasher.update(buffer,0,n);
            }
        }
        if(length==0)throw new Rejected(413,"Файл пуст.");
        String hash=digest(hasher);
        JSONObject start=new JSONObject().put("name",name).put("kind",kind).put("size",length).put("sha256",hash);
        JSONObject state;
        try { state=new JSONObject(request("/api/uploads",start)); }
        catch(Rejected oldServer) {
            if(oldServer.code!=404)throw oldServer;
            return legacyUpload(uri,kind,name);
        }
        if(!state.has("file")) {
            String id=state.getString("id");
            long offset=state.getLong("received");
            if(!id.matches("[a-fA-F0-9-]{36}") || offset<0 || offset>=length ||
                offset%buffer.length!=0 || state.getInt("chunk")!=buffer.length) throw new IOException();
            try (InputStream in=resolver.openInputStream(uri)) {
                if(in==null)throw new IOException();
                for(long left=offset;left>0;) {
                    int n=in.read(buffer,0,(int)Math.min(buffer.length,left));
                    if(n<0 || closed)throw new IOException();
                    left-=n;
                }
                long first=offset,started=android.os.SystemClock.elapsedRealtime();
                while(offset<length) {
                    int count=(int)Math.min(buffer.length,length-offset);
                    for(int pos=0;pos<count;) {
                        int n=in.read(buffer,pos,count-pos);
                        if(n<0 || closed)throw new IOException();
                        pos+=n;
                    }
                    if(speed>=128 && speed<=8192) {
                        long expected=(offset-first+count)*1000/(speed*1024L);
                        long wait=expected-(android.os.SystemClock.elapsedRealtime()-started);
                        if(wait>0)android.os.SystemClock.sleep(wait);
                        if(closed)throw new IOException();
                    }
                    HttpsURLConnection c=open("/api/uploads/"+id+"?offset="+offset);
                    c.setRequestMethod("PUT");
                    c.setDoOutput(true);
                    c.setRequestProperty("Content-Type","application/octet-stream");
                    c.setFixedLengthStreamingMode(count);
                    try(OutputStream out=c.getOutputStream()){out.write(buffer,0,count);}
                    state=new JSONObject(read(c));
                    offset+=count;
                    if(state.getLong("received")!=offset)throw new IOException();
                }
            }
        }
        JSONObject confirmed=state.getJSONObject("file");
        if(!hash.equals(confirmed.getString("sha256")) || length!=confirmed.getLong("size"))
            throw new Rejected(409,"Итоговый файл отличается от выбранного.");
        return confirmed;
    }

    private JSONObject legacyUpload(Uri uri,String kind,String name) throws IOException,JSONException {
        String boundary="SkyShelf-"+UUID.randomUUID();
        HttpsURLConnection c=open("/api/files?kind="+kind);
        c.setRequestMethod("POST");
        c.setRequestProperty("Content-Type","multipart/form-data; boundary="+boundary);
        c.setChunkedStreamingMode(65536);
        c.setDoOutput(true);
        String mime=resolver.getType(uri);
        if (mime==null || !mime.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+")) mime="application/octet-stream";
        String head="--"+boundary+"\r\nContent-Disposition: form-data; name=\"file\"; filename=\""+name
                +"\"\r\nContent-Type: "+mime+"\r\n\r\n";
        MessageDigest sha=sha256();
        try (InputStream in=resolver.openInputStream(uri); OutputStream out=c.getOutputStream()) {
            if (in==null) throw new IOException();
            out.write(head.getBytes(StandardCharsets.UTF_8));
            copy(in,out,MAX_FILE,sha);
            out.write(("\r\n--"+boundary+"--\r\n").getBytes(StandardCharsets.UTF_8));
        }
        JSONObject file=new JSONObject(read(c));
        if (!digest(sha).equalsIgnoreCase(file.getString("sha256")))
            throw new Rejected(0,"SHA-256 после отправки отличается. Проверьте файл в архиве.");
        return file;
    }

    private void download(Uri uri,JSONObject p) throws IOException,JSONException {
        String id=p.getString("id"),expected=p.getString("sha256");
        long size=p.getLong("size");
        if (!id.matches("[a-fA-F0-9-]{1,64}") || !expected.matches("[a-fA-F0-9]{64}")) throw new JSONException("metadata");
        if (size<=0 || size>MAX_FILE) throw new Rejected(413,"Выберите файл до 512 МиБ.");
        HttpsURLConnection c=open("/api/files/"+id);
        check(c);
        MessageDigest sha=sha256();
        try (InputStream in=c.getInputStream(); ParcelFileDescriptor fd=resolver.openFileDescriptor(uri,"rw")) {
            if (fd==null || fd.getStatSize()!=0) throw new Rejected(0,"Выберите новый пустой локальный файл.");
            try (ParcelFileDescriptor.AutoCloseOutputStream out=new ParcelFileDescriptor.AutoCloseOutputStream(fd)) {
                try {
                    long count=copy(in,out,size,sha);
                    if (count!=size || !digest(sha).equalsIgnoreCase(expected))
                        throw new Rejected(0,"Размер или SHA-256 файла не совпадает с архивом.");
                } catch (IOException | RuntimeException failure) {
                    out.getChannel().truncate(0);
                    throw failure;
                }
            }
        }
    }

    private static MessageDigest sha256() {
        try { return MessageDigest.getInstance("SHA-256"); }
        catch (NoSuchAlgorithmException impossible) { throw new AssertionError(impossible); }
    }
    private static String digest(MessageDigest sha) {
        StringBuilder out=new StringBuilder(64);
        for (byte b:sha.digest()) out.append(Integer.toHexString((b&255)+256).substring(1));
        return out.toString();
    }
}
