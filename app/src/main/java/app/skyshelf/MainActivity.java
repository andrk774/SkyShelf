package app.skyshelf;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String ORIGIN="https://appassets.androidplatform.net/";
    private static final int MEDIA=7, HASH=8, SAVE=9, CLIP=10, TRACK=11, HUB_DOCUMENT=12;
    private final ArrayList<Uri> media=new ArrayList<>();
    private Uri clipSource;
    private long clipIn,clipOut;
    private final ExecutorService io=Executors.newSingleThreadExecutor();
    private Hub hub;
    private boolean hubBusy;
    private String documentAction, documentPayload;
    private FrameLayout root;
    private WebView web;
    private LinearLayout fpv;
    private TextView telemetry;
    private App app;
    private ValueCallback<Uri[]> picker;
    private byte[] pending;
    private boolean ready, foreground;
    private String hash;
    private String requestedModel;
    private void chooseDevice(Intent intent) {
        String name=intent==null?null:intent.getStringExtra("model");
        if (name!=null && name.length()<=96) {
            requestedModel=name;
            js("window.useModel && window.useModel("+JSONObject.quote(name)+")");
        }
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        chooseDevice(intent);
    }

    @SuppressWarnings("deprecation") // setDecorFitsSystemWindows is needed on Android 11–14.
    @SuppressLint("SetJavaScriptEnabled")
    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        app=(App)getApplication();
        if (checkSelfPermission(Manifest.permission.INTERNET)==PackageManager.PERMISSION_GRANTED)
            hub=new Hub(getContentResolver());
        chooseDevice(getIntent());
        if (Build.VERSION.SDK_INT>=33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
        if (Build.VERSION.SDK_INT>=30 && Build.VERSION.SDK_INT<35) getWindow().setDecorFitsSystemWindows(false);
        root=new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(13,32,38));
        root.setOnApplyWindowInsetsListener((v,i)-> {
            if (Build.VERSION.SDK_INT>=30) {
                android.graphics.Insets inset=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                v.setPadding(inset.left,inset.top,inset.right,inset.bottom);
            }
            return i;
        });
        web=new WebView(this);
        root.addView(web);
        setContentView(root);
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                String url=req.getUrl().toString();
                if (url.startsWith(ORIGIN)) {
                    String file=url.substring(ORIGIN.length());
                    if (file.matches("index[.]html|style[.]css|app[.]js|sync[.]js|core[.]js|drone[.]svg|(models|updates|firmware)[.]json")) {
                        String mime=file.endsWith("html")?"text/html":file.endsWith("css")?"text/css":
                            file.endsWith("svg")?"image/svg+xml":file.endsWith("js")?"application/javascript":"application/json";
                        try { return new WebResourceResponse(mime,"UTF-8",getAssets().open(file)); }
                        catch (IOException ignored) {}
                    }
                }
                return new WebResourceResponse("text/plain","UTF-8",403,"Local only",null,new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onPageFinished(WebView v,String url) {
                if (url.equals(ORIGIN+"index.html")) { ready=true; app.refresh(); reportHash(); }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> callback,FileChooserParams params) {
                if (picker!=null) picker.onReceiveValue(null);
                picker=callback;
                Intent open=document("*/*").putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/*","video/*"})
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);
                if (!launch(open,MEDIA)) { callback.onReceiveValue(null); picker=null; }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(),"Sky");
        web.loadUrl(ORIGIN+"index.html");
    }

    private void js(String script) {
        if (ready && !isDestroyed()) web.evaluateJavascript(script,null);
    }
    void receive(JSONObject data) {
        if (!app.live() && fpv!=null) closeVideo();
        if (fpv!=null) telemetry.setText((data.optBoolean("recording")?"● REC   ":"")+
            (data.optBoolean("video")?"Камера":"Ожидание видео")+"   ·   АКБ "+data.optString("battery","—")+
            "%   ·   GPS "+data.optString("satellites","—"));
        js("window.onSky && window.onSky("+data+")");
    }
    void message(String text) {
        if (!isDestroyed()) Toast.makeText(this,text,Toast.LENGTH_SHORT).show();
    }
    private Intent document(String type) { return new Intent(Intent.ACTION_OPEN_DOCUMENT).setType(type).addCategory(Intent.CATEGORY_OPENABLE); }
    private boolean launch(Intent i,int code) {
        try { if (code<0) startActivity(i); else startActivityForResult(i,code); return true; }
        catch (RuntimeException e) { message("Нет приложения для этого действия"); return false; }
    }

    private void contactHub(String action,String payload,Uri uri) {
        io.execute(()->{
            String result=hub.run(action,payload,uri);
            runOnUiThread(()->{
                hubBusy=false;
                js("window.hubReceive && window.hubReceive("+JSONObject.quote(action)+","+JSONObject.quote(result)+")");
            });
        });
    }
    private void requestHub(String action,String payload) {
        if (hub==null || hubBusy || action==null || payload==null || isDestroyed()) return;
        boolean upload="upload".equals(action);
        if (upload || "download".equals(action)) {
            try {
                JSONObject details=new JSONObject(payload);
                Intent chooser;
                if (upload) {
                    chooser=document("*/*");
                    if ("media".equals(details.getString("kind")))
                        chooser.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/*","video/*"});
                } else {
                    String name=details.getString("name").replaceAll("[^\\p{L}\\p{N}() ._-]","_");
                    chooser=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE,name);
                }
                if (foreground && launch(chooser,HUB_DOCUMENT)) {
                    documentAction=action; documentPayload=payload; hubBusy=true;
                    return;
                }
            } catch (org.json.JSONException ignored) {}
            js("window.hubReceive && window.hubReceive("+JSONObject.quote(action)+",null)");
            return;
        }
        hubBusy=true;
        contactHub(action,payload,null);
    }

    private final class Bridge {
        @JavascriptInterface public boolean canSync() { return hub!=null; }
        @JavascriptInterface public void sync(String action,String payload) {
            runOnUiThread(()->requestHub(action,payload));
        }
        @JavascriptInterface public void panel(String address) {
            if (hub==null || address==null) return;
            runOnUiThread(()->{
                try {
                    String site=Hub.endpoint(address);
                    launch(new Intent(Intent.ACTION_VIEW,Uri.parse(site+"/")),-1);
                } catch (IllegalArgumentException e) { message("Укажите адрес сервера HTTPS без пути и параметров"); }
            });
        }
        @JavascriptInterface public String family() { return app.family(); }
        @JavascriptInterface public String model() { return requestedModel; }
        @JavascriptInterface public void companion(String sdk,String name) {
            if (!"4".equals(sdk) && !"5".equals(sdk)) return;
            runOnUiThread(()->{
                Intent i=getPackageManager().getLaunchIntentForPackage("app.skyshelf.v"+sdk);
                if (i==null) message("Установите сборку SkyShelf SDK "+sdk+" с ключом DJI");
                else launch(i.putExtra("model",name),-1);
            });
        }
        @JavascriptInterface public void importTrack() {
            runOnUiThread(()->launch(document("*/*"),TRACK));
        }
        @JavascriptInterface public void connect() { runOnUiThread(() -> ask()); }
        @JavascriptInterface public void command(String name) {
            runOnUiThread(()-> { if (foreground && name!=null) app.command(name); });
        }
        @JavascriptInterface public void video() { runOnUiThread(()->openVideo()); }
        @JavascriptInterface public void firmware() {
            runOnUiThread(()->launch(document("*/*"),HASH));
        }
        @JavascriptInterface public void open(String url) {
            if (Files.official(url)) runOnUiThread(()->launch(new Intent(Intent.ACTION_VIEW,Uri.parse(url)),-1));
        }
        @JavascriptInterface public void maps(double lat,double lon) {
            if (Math.abs(lat)<=90 && Math.abs(lon)<=180) runOnUiThread(()-> {
                String point=lat+","+lon;
                launch(new Intent(Intent.ACTION_VIEW, Uri.parse("geo:"+point+"?q="+point)),-1);
            });
        }
        @JavascriptInterface public void launchDJI(String name) {
            String id="DJI GO".equals(name)?"dji.pilot":"DJI GO 4".equals(name)?"dji.go.v4":
                "DJI Fly".equals(name)?"dji.go.v5":null;
            if (id!=null) runOnUiThread(()->{
                Intent i=getPackageManager().getLaunchIntentForPackage(id);
                if (i!=null) launch(i,-1);
                else message(name+" не установлено. Откройте страницу загрузки DJI.");
            });
        }
        @JavascriptInterface public void save(String type,String value) {
            if (value==null || value.length()>12582912 || !type.matches("jpg|csv|gpx")) return;
            boolean photo=type.equals("jpg");
            byte[] bytes;
            try { bytes=photo?Base64.decode(value,Base64.DEFAULT):value.getBytes(StandardCharsets.UTF_8); }
            catch (IllegalArgumentException e) { return; }
            runOnUiThread(()->{
                if (pending!=null || !foreground) return;
                String mime=photo?"image/jpeg":type.equals("csv")?"text/csv":"application/gpx+xml";
                pending=bytes;
                if (!launch(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(mime).putExtra(Intent.EXTRA_TITLE,"SkyShelf-"+System.currentTimeMillis()+"."+type),SAVE)) pending=null;
            });
        }
        @JavascriptInterface public void clip(int index,long start,long end) {
            runOnUiThread(()->{
                if (index<0 || index>=media.size() || !foreground || start<0 || end<=start) return;
                clipSource=media.get(index); clipIn=start; clipOut=end;
                if (!launch(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("video/mp4").putExtra(Intent.EXTRA_TITLE,"SkyShelf-"+System.currentTimeMillis()+".mp4"),CLIP))
                    clipSource=null;
            });
        }
        @JavascriptInterface public void quit() { runOnUiThread(()->finish()); }
    }

    @Override protected void onActivityResult(int code,int result,Intent intent) {
        super.onActivityResult(code,result,intent);
        Uri uri=result==RESULT_OK && intent!=null ? intent.getData():null;
        if (code==HUB_DOCUMENT && documentAction!=null) {
            contactHub(documentAction,documentPayload,uri);
            documentAction=null; documentPayload=null;
            return;
        }
        if (code==MEDIA && picker!=null) {
            ArrayList<Uri> uris=new ArrayList<>();
            if (uri!=null) uris.add(uri);
            else if (result==RESULT_OK && intent!=null && intent.getClipData()!=null) {
                for (int i=0;i<Math.min(12,intent.getClipData().getItemCount());i++)
                    uris.add(intent.getClipData().getItemAt(i).getUri());
            }
            uris.removeIf(u->u==null || !"content".equals(u.getScheme()));
            if (!uris.isEmpty()) { media.clear(); media.addAll(uris); }
            picker.onReceiveValue(uris.isEmpty()?null:uris.toArray(new Uri[0]));
            picker=null;
            return;
        }
        if (code==CLIP) {
            final Uri source=clipSource;
            final long start=clipIn, end=clipOut;
            clipSource=null;
            if (source==null || uri==null) return;
            message("Сохраняю фрагмент MP4…");
            io.execute(()->{
                try {
                    String summary=Clip.export(getContentResolver(),source,uri,start,end);
                    runOnUiThread(()->message(summary));
                } catch (IOException | RuntimeException e) {
                    runOnUiThread(()->message("Не удалось записать MP4. Проверьте формат и свободное место."));
                }
            });
            return;
        }
        final byte[] bytes=pending;
        if (code==SAVE) pending=null;
        if (uri==null || !"content".equals(uri.getScheme())) return;
        if (code==TRACK) {
            io.execute(()->{
                try (InputStream stream=getContentResolver().openInputStream(uri);
                        ByteArrayOutputStream output=new ByteArrayOutputStream()) {
                    byte[] buffer=new byte[8192];
                    for (int n; (n=stream.read(buffer))!=-1;) {
                        if (output.size()+n>1024*1024) throw new IOException();
                        output.write(buffer,0,n);
                    }
                    String text=output.toString("UTF-8");
                    if (!text.matches("[a-z0-9_,.\\r\\n+E-]+")) throw new IOException();
                    runOnUiThread(()->js("window.readTrack("+JSONObject.quote(text)+")"));
                } catch (Exception e) {
                    runOnUiThread(()->message("Выберите исходный CSV SkyShelf размером до 1 МБ"));
                }
            });
        }
        if (code==HASH) {
            message("Считаю SHA-256…");
            io.execute(()->{
                try (InputStream in=getContentResolver().openInputStream(uri)) {
                    String key=Files.digest(in);
                    runOnUiThread(()->{ hash=key; reportHash(); });
                } catch (Exception e) { runOnUiThread(()->message("Ошибка чтения. Выберите ZIP или BIN до 256 МБ.")); }
            });
        }
        if (code==SAVE && bytes!=null) io.execute(()->{
            try (OutputStream out=getContentResolver().openOutputStream(uri,"wt")) {
                if (out==null) throw new IOException();
                out.write(bytes);
            } catch (Exception e) { runOnUiThread(()->message("Не удалось записать файл")); return; }
            runOnUiThread(()->message("Файл сохранён"));
        });
    }

    private void reportHash() {
        if (foreground && hash!=null && ready) {
            js("window.checkedFile && window.checkedFile("+JSONObject.quote(hash)+")");
            hash=null;
        }
    }
    private void ask() {
        if (!foreground || !app.available()) { app.refresh(); return; }
        ArrayList<String> missing=new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED) {
            missing.add(Manifest.permission.ACCESS_COARSE_LOCATION);
            missing.add(Manifest.permission.ACCESS_FINE_LOCATION);
        }
        if (Build.VERSION.SDK_INT<=28 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)!=PackageManager.PERMISSION_GRANTED)
            missing.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
        if (missing.isEmpty()) app.start();
        else requestPermissions(missing.toArray(new String[0]),1);
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results) {
        super.onRequestPermissionsResult(code,permissions,results);
        if (code!=1 || results.length==0) return;
        for (int result:results) if (result!=PackageManager.PERMISSION_GRANTED) {
            message("Для подключения SDK требуются разрешения. Автономные функции доступны.");
            return;
        }
        app.start();
    }

    private Button control(String text,Runnable action) {
        Button b=new Button(this);
        b.setAllCaps(false); b.setText(text); b.setTextSize(14); b.setOnClickListener(v->action.run());
        return b;
    }
    private void openVideo() {
        if (!foreground || !app.live() || fpv!=null) return;
        fpv=new LinearLayout(this); fpv.setOrientation(LinearLayout.VERTICAL); fpv.setBackgroundColor(Color.BLACK);
        telemetry=new TextView(this); telemetry.setTextColor(Color.WHITE); telemetry.setGravity(Gravity.CENTER);
        fpv.addView(telemetry,-1,(int)(40*getResources().getDisplayMetrics().density));
        SurfaceView video=new SurfaceView(this);
        video.getHolder().addCallback(new SurfaceHolder.Callback() {
            @Override public void surfaceCreated(SurfaceHolder h) {}
            @Override public void surfaceChanged(SurfaceHolder h,int fmt,int w,int height) { app.holder(h,w,height); }
            @Override public void surfaceDestroyed(SurfaceHolder h) { app.holder(null,0,0); }
        });
        FrameLayout stage=new FrameLayout(this);
        stage.addView(video);
        stage.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
            int w=Math.min(r-l,(b-t)*16/9);
            if (w>0 && w!=video.getLayoutParams().width) video.setLayoutParams(new FrameLayout.LayoutParams(w,w*9/16,Gravity.CENTER));
        });
        fpv.addView(stage,new LinearLayout.LayoutParams(-1,0,1));
        LinearLayout row=new LinearLayout(this);
        for (Button b:new Button[]{control("Фото",()->app.command("photo")),control("Запись",()->app.command("record")),
                control("Стоп",()->app.command("stop")),control("Назад",this::closeVideo)})
            row.addView(b,new LinearLayout.LayoutParams(0,-2,1));
        fpv.addView(row); root.addView(fpv);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        app.refresh();
    }
    private void closeVideo() {
        if (fpv==null) return;
        app.holder(null,0,0);
        root.removeView(fpv); fpv=null; telemetry=null;
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    @Override protected void onResume() {
        super.onResume(); foreground=true; app.active=this; web.onResume(); app.refresh(); reportHash();
    }
    @Override protected void onPause() {
        foreground=false; app.pause(); closeVideo();
        if (app.active==this) app.active=null;
        js("window.pauseSky && window.pauseSky()");
        web.onPause(); super.onPause();
    }
    @SuppressWarnings("deprecation") // API 26 through 32
    @Override public void onBackPressed() { handleBack(); }
    private void handleBack() {
        if (fpv!=null) closeVideo();
        else if (ready) js("window.backSky ? window.backSky() : Sky.quit()");
        else finish();
    }
    @Override protected void onDestroy() {
        ready=false;
        if (hub!=null) hub.close();
        io.shutdownNow();
        if (picker!=null) picker.onReceiveValue(null);
        root.removeView(web); web.destroy(); super.onDestroy();
    }
}
