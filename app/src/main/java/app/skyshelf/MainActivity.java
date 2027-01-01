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
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;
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
    private MediaFolder mediaFolder;
    private static final int MEDIA_TREE=15, AUTHENTICATE=14, MEDIA=7, HASH=8, SAVE=9, CLIP=10, TRACK=11, HUB_DOCUMENT=12, REVIEW=13;
    private final ArrayList<Uri> media=new ArrayList<>();
    private Uri clipSource;
    private long clipIn,clipOut;
    private int clipSound=-2;
    private final ExecutorService io=Executors.newSingleThreadExecutor();
    private Hub hub;
    private boolean hubBusy;
    private String documentAction, documentPayload;
    private FrameLayout root;
    private WebView web;
    private LinearLayout fpv;
    private TextView telemetry;
    private boolean thirds, portrait;
    private TextToSpeech reader;
    private String pendingStep;
    private boolean readerReady;
    private String videoKeys = "battery,satellites";
    private App app;
    private ValueCallback<Uri[]> picker;
    private byte[] pending;
    private boolean ready, foreground, multiPicker, mediaPicker;
    private String hash;
    private String requestedModel;
    private String shortcut;
    private boolean checkingLock, unlocked, uiStarted;
    private android.content.SharedPreferences localSecurity() {
        return getSharedPreferences("local-security",MODE_PRIVATE);
    }
    private boolean lockEnabled() {return localSecurity().getBoolean("screen_lock",false);}
    private boolean changingLock;
    @SuppressWarnings("deprecation") // System credential screen also works on API 26.
    private void authenticate(boolean toggling) {
        if(checkingLock)return;
        android.app.KeyguardManager guard=getSystemService(android.app.KeyguardManager.class);
        Intent prompt=guard==null?null:guard.createConfirmDeviceCredentialIntent("SkyShelf",
            toggling?"Изменение защиты приложения":"Открыть локальный журнал");
        if(prompt==null){
            message("Настройте PIN или пароль экрана в параметрах Android.");
            if(lockEnabled())finish();
            return;
        }
        checkingLock=true;
        changingLock=toggling;
        if(!toggling)root.setVisibility(View.INVISIBLE);
        if(!launch(prompt,AUTHENTICATE)){checkingLock=false;if(lockEnabled())finish();}
    }
    private void offerShortcuts() {
        android.content.pm.ShortcutManager menu=getSystemService(android.content.pm.ShortcutManager.class);
        if(menu==null||menu.isRateLimitingActive())return;
        String[][] items={{"log","Журнал"},{"models","Модели"},{"training","Практикум"}};
        ArrayList<android.content.pm.ShortcutInfo> links=new ArrayList<>();
        for(String[] item:items)links.add(new android.content.pm.ShortcutInfo.Builder(this,item[0])
            .setShortLabel(item[1]).setIcon(android.graphics.drawable.Icon.createWithResource(this,getApplicationInfo().icon))
            .setIntent(new Intent(this,MainActivity.class).setAction(Intent.ACTION_VIEW).putExtra("view",item[0])).build());
        try { if(menu.getDynamicShortcuts().isEmpty())menu.setDynamicShortcuts(links); }
        catch(RuntimeException ignored){ /* Some profiles disable launcher shortcuts. */ }
    }
    private void chooseDevice(Intent intent) {
        String section=intent==null?null:intent.getStringExtra("view");
        if("log".equals(section)||"models".equals(section)||"training".equals(section)){
            shortcut=section;
            js("if(loaded) go("+JSONObject.quote(section)+")");
        }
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
        mediaFolder=new MediaFolder(this);
        if (checkSelfPermission(Manifest.permission.INTERNET)==PackageManager.PERMISSION_GRANTED)
            hub=new Hub(getContentResolver());
        chooseDevice(getIntent());
        offerShortcuts();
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
                    if (file.matches("(index|compat)[.]html|(style|desk|equipment|research|journal|training|planner)[.]css|(language|compat|app|sync|core|desk|privacy|training|equipment|research|journal|planner)[.]js|drone[.]svg|(models|updates|firmware|research-data)[.]json")) {
                        String mime=file.endsWith("html")?"text/html":file.endsWith("css")?"text/css":
                            file.endsWith("svg")?"image/svg+xml":file.endsWith("js")?"application/javascript":"application/json";
                        try { return new WebResourceResponse(mime,"UTF-8",getAssets().open(file)); }
                        catch (IOException ignored) {}
                    }
                }
                return new WebResourceResponse("text/plain","UTF-8",403,"Local only",null,new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                ready=false;
                root.removeView(view);
                if (getIntent().getBooleanExtra("recovered",false)) {
                    message("Не удалось перезапустить интерфейс. Проверьте обновления Android System WebView");
                    finish();
                } else {
                    getIntent().putExtra("recovered",true);
                    recreate();
                }
                return true;
            }
            @Override public void onPageFinished(WebView v,String url) {
                if (url.equals(ORIGIN+"index.html")) { ready=true; app.refresh(); reportHash(); }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> callback,FileChooserParams params) {
                if (picker!=null) picker.onReceiveValue(null);
                picker=callback;
                multiPicker=params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE;
                Intent open=document("*/*");
                mediaPicker=multiPicker && java.util.Arrays.stream(params.getAcceptTypes())
                    .anyMatch(t->t.startsWith("image/") || t.startsWith("video/"));
                if (mediaPicker) open.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/*","video/*"});
                if (multiPicker) open.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);
                if (mediaPicker) {
                    io.execute(()->{
                        String label=mediaFolder.status(open);
                        runOnUiThread(()->{
                            if(isDestroyed()||picker!=callback)return;
                            folderResult(label);
                            if(!foreground||!launch(open,MEDIA)){picker=null;callback.onReceiveValue(null);}
                        });
                    });
                } else if (!launch(open,MEDIA)) { callback.onReceiveValue(null); picker=null; }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(),"Sky");
        if(lockEnabled()) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            root.setVisibility(View.INVISIBLE);
        } else {uiStarted=true;web.loadUrl(startPage());}
    }

    private String startPage() {
        // Use the engine version, not the Android API. Updated Android 8 can use the full app.
        android.content.pm.PackageInfo engine=WebView.getCurrentWebViewPackage();
        if (engine!=null && engine.versionName!=null) {
            try {
                int major=Integer.parseInt(engine.versionName.split("[.]",2)[0]);
                if (major<100) return ORIGIN+"compat.html";
            } catch (NumberFormatException ignored) {}
        }
        return ORIGIN+"index.html";
    }

    private void js(String script) {
        if (ready && !isDestroyed()) web.evaluateJavascript(script,null);
    }
    void receive(JSONObject data) {
        if (!app.live() && fpv!=null) closeVideo();
        if (fpv!=null) telemetry.setText(Viewfinder.text(data, videoKeys));
        js("window.onSky && window.onSky("+data+")");
    }
    void message(String text) {
        if (!isDestroyed()) Toast.makeText(this,text,Toast.LENGTH_SHORT).show();
    }
    private Intent document(String type) { return new Intent(Intent.ACTION_OPEN_DOCUMENT).setType(type).addCategory(Intent.CATEGORY_OPENABLE); }
    private boolean launch(Intent i,int code) {
        try { if (code<0) startActivity(i); else startActivityForResult(i,code); return true; }
        catch (RuntimeException e) { message("Нет приложения для этого действия в текущем профиле. Проверьте ограничения рабочего профиля."); return false; }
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
        if ("login".equals(action) || "logout".equals(action)) TransferJob.cancel(this,hub);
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

    private void folderResult(String label) {
        js("window.mediaFolderResult?.("+(label==null?"null":JSONObject.quote(label))+")");
    }

    private void updateFolder(Uri tree,int flags,boolean forget) {
        if(isDestroyed())return;
        io.execute(()->{
            boolean success=forget?mediaFolder.forget():tree==null||mediaFolder.remember(tree,flags);
            String label=mediaFolder.status(null);
            runOnUiThread(()->{
                if(isDestroyed())return;
                folderResult(label);
                if(!success)message("Не удалось изменить доступ. Проверьте разрешения Android и выберите папку заново.");
            });
        });
    }

    private final class Bridge {
        @JavascriptInterface public void checkMediaFolder() {
            runOnUiThread(()->updateFolder(null,0,false));
        }
        @JavascriptInterface public void forgetMediaFolder() {
            runOnUiThread(()->updateFolder(null,0,true));
        }
        @JavascriptInterface public void chooseMediaFolder() {
            runOnUiThread(()->{
                if(foreground&&!isDestroyed())launch(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION),
                    MEDIA_TREE);
            });
        }
        @JavascriptInterface public void clearPreviews() {
            runOnUiThread(()->{
                web.clearCache(true);
                js("window.discardPreview?.()");
                message("Кеш WebView очищен. Журнал и исходники сохранены.");
            });
        }
        @JavascriptInterface public String initialView() {return shortcut;}
        @JavascriptInterface public boolean thermalLimit() {
            if (Build.VERSION.SDK_INT<29) return false;
            try {
                android.os.PowerManager power=getSystemService(android.os.PowerManager.class);
                return power!=null && power.getCurrentThermalStatus()>=android.os.PowerManager.THERMAL_STATUS_MODERATE;
            } catch (RuntimeException unavailable) {return false;}
        }
        @JavascriptInterface public boolean deviceLock() {return lockEnabled();}
        @JavascriptInterface public void toggleLock() {runOnUiThread(()->authenticate(true));}
        @JavascriptInterface public String compatibility() { return app.report(hub!=null); }
        @JavascriptInterface public boolean offlineNext(boolean value) {
            File marker=app.offlineMarker();
            try {
                if(value) return marker.createNewFile() || marker.isFile();
                return !marker.exists() || marker.delete();
            } catch(IOException ignored) { return false; }
        }
        @JavascriptInterface public void permissions() {
            runOnUiThread(()->launch(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:"+getPackageName())),-1));
        }
        @JavascriptInterface public String scheduledStatus() { return hub==null?"":TransferJob.status(); }
        @JavascriptInterface public void cancelScheduled() {
            if (hub!=null) runOnUiThread(()->TransferJob.cancel(MainActivity.this,hub));
        }
        @JavascriptInterface public boolean canSync() { return hub!=null; }
        @JavascriptInterface public boolean wifiActive() {
            if (hub==null) return false;
            try {
                if (checkSelfPermission(Manifest.permission.ACCESS_NETWORK_STATE)
                        !=PackageManager.PERMISSION_GRANTED) return false;
                android.net.ConnectivityManager manager=getSystemService(android.net.ConnectivityManager.class);
                android.net.Network current=manager==null ? null : manager.getActiveNetwork();
                if (current==null) return false;
                android.net.NetworkCapabilities caps=manager.getNetworkCapabilities(current);
                // A local SkyShelf server can work without validated internet access.
                // Mixed and VPN routes cannot guarantee Wi-Fi-only transmission.
                return caps!=null && caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)
                    && !caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR)
                    && !caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN)
                    && current.equals(manager.getActiveNetwork());
            } catch (RuntimeException unavailable) { return false; }
        }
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
        @JavascriptInterface public boolean hasCompanion(String sdk) {
            return ("4".equals(sdk) || "5".equals(sdk)) &&
                getPackageManager().getLaunchIntentForPackage("app.skyshelf.v"+sdk) != null;
        }
        @JavascriptInterface public void copyPackage(String sdk) {
            if (!"4".equals(sdk) && !"5".equals(sdk)) return;
            runOnUiThread(()->{
                android.content.ClipboardManager cm=getSystemService(android.content.ClipboardManager.class);
                cm.setPrimaryClip(android.content.ClipData.newPlainText("SkyShelf", "app.skyshelf.v"+sdk));
                if (Build.VERSION.SDK_INT<33) message("Имя пакета скопировано");
            });
        }
        @JavascriptInterface public void readStep(String text) {
            if (text!=null && !text.isEmpty() && text.length()<=180)
                runOnUiThread(()->readInstruction(text));
        }
        @JavascriptInterface public void printSheet() {
            runOnUiThread(()->{
                if (!foreground) return;
                try {
                    android.print.PrintManager pm=getSystemService(android.print.PrintManager.class);
                    pm.print("SkyShelf", web.createPrintDocumentAdapter("SkyShelf"), null);
                } catch (RuntimeException ex) { message("Печать недоступна"); }
            });
        }
        @JavascriptInterface public long freeBytes() { return getFilesDir().getUsableSpace(); }
        @JavascriptInterface public int phoneBattery() {
            return getSystemService(android.os.BatteryManager.class)
                .getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY);
        }
        @JavascriptInterface public void guides(boolean grid,boolean vertical,String fields) {
            if (fields==null || !fields.matches("[a-z]+(,[a-z]+){0,2}") || fields.length()>48) return;
            runOnUiThread(()->{ thirds=grid; portrait=vertical; videoKeys=fields; });
        }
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
        @JavascriptInterface public void reviewApk() {
            runOnUiThread(()->launch(document("application/vnd.android.package-archive"),REVIEW));
        }
        @JavascriptInterface public void firmware() {
            runOnUiThread(()->launch(document("*/*"),HASH));
        }
        @JavascriptInterface public void open(String url) {
            if (Files.official(url)) runOnUiThread(()->launch(new Intent(Intent.ACTION_VIEW,Uri.parse(url)),-1));
        }
        @JavascriptInterface public void maps(double lat,double lon) {
            if (Math.abs(lat)<=90 && Math.abs(lon)<=180) runOnUiThread(()-> {
                String point=lat+","+lon;
                {
                    Intent view=new Intent(Intent.ACTION_VIEW, Uri.parse("geo:"+point+"?q="+point));
                    if (view.resolveActivity(getPackageManager())!=null) launch(view,-1);
                    else message("Нет доступного приложения карт в этом профиле");
                }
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
            saveNamed(type,value,"SkyShelf-"+System.currentTimeMillis());
        }
        @JavascriptInterface public void saveNamed(String type,String value,String stem) {
            if (stem==null || !stem.matches("[a-zA-Zа-яА-ЯёЁ0-9_-]{1,96}")) return;
            if (value==null || value.length()>12582912 || type==null || !type.matches("jpg|png|csv|gpx|json|geojson|kml|txt|xlsx|zip|webm")) return;
            boolean binary=type.matches("jpg|png|xlsx|zip|webm");
            byte[] bytes;
            try { bytes=binary?Base64.decode(value,Base64.DEFAULT):value.getBytes(StandardCharsets.UTF_8); }
            catch (IllegalArgumentException e) { return; }
            runOnUiThread(()->{
                if (pending!=null || !foreground) return;
                String mime=switch(type) {
                    case "jpg" -> "image/jpeg";
                    case "png" -> "image/png";
                    case "zip" -> "application/zip";
                    case "webm" -> "video/webm";
                    case "xlsx" -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
                    case "csv" -> "text/csv";
                    case "json" -> "application/json";
                    case "geojson" -> "application/geo+json";
                    case "kml" -> "application/vnd.google-earth.kml+xml";
                    case "gpx" -> "application/gpx+xml";
                    default -> "text/plain";
                };
                pending=bytes;
                if (!launch(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(mime).putExtra(Intent.EXTRA_TITLE,stem+"."+type),SAVE)) pending=null;
            });
        }
        @JavascriptInterface public void inspectClip(int index,long start,int ticket) {
            runOnUiThread(()->{
                if (index<0 || index>=media.size() || !foreground) return;
                final Uri source=media.get(index);
                io.execute(()->{
                    String result;
                    try {
                        result=Clip.inspect(getContentResolver(),source,start).toString();
                    } catch (Exception failure) { result="null"; }
                    final String data=result;
                    runOnUiThread(()->js("window.clipInfo?.("+ticket+","+data+")"));
                });
            });
        }
        @JavascriptInterface public void clip(int index,long start,long end) {
            clipAudio(index,start,end,-2);
        }
        @JavascriptInterface public void clipAudio(int index,long start,long end,int audio) {
            runOnUiThread(()->{
                if (index<0 || index>=media.size() || !foreground || start<0 || end<=start) return;
                clipSource=media.get(index); clipIn=start; clipOut=end; clipSound=audio;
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
        if(code==AUTHENTICATE) {
            if(!checkingLock)return;
            checkingLock=false;
            if(changingLock) {
                changingLock=false;
                if(result==RESULT_OK) {
                    boolean enable=!lockEnabled();
                    if(!localSecurity().edit().putBoolean("screen_lock",enable).commit()){
                        message("Не удалось сохранить настройку");return;
                    }
                    if(enable)getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
                    unlocked=true;
                    js("window.showCompatibility?.()");
                }
            }else if(result==RESULT_OK) {
                unlocked=true;root.setVisibility(View.VISIBLE);
                if(!uiStarted){uiStarted=true;web.loadUrl(startPage());}
            } else finish();
            return;
        }
        if (code==MEDIA_TREE) {
            if(uri!=null)updateFolder(uri,intent.getFlags(),false);
            else message("Выбор папки отменён");
            return;
        }
        if (code==REVIEW) {
            if(uri==null) { js("window.apkResult?.('Выбор отменён')"); return; }
            io.execute(()->{
                try {
                    String resultText=PackageReview.inspect(this,uri);
                    runOnUiThread(()->js("window.apkResult?.("+resultText+")"));
                } catch(Exception ignored) {
                    runOnUiThread(()->js("window.apkResult?.('Проверьте подпись, свободное место и формат APK до 512 МиБ.')"));
                }
            });
            return;
        }
        if (code==HUB_DOCUMENT && documentAction!=null) {
            final String action=documentAction, payload=documentPayload;
            if("upload".equals(action) && uri!=null && "content".equals(uri.getScheme())) {
                io.execute(()->{
                    String display=null;
                    try(android.database.Cursor cursor=getContentResolver().query(uri,
                            new String[]{android.provider.OpenableColumns.DISPLAY_NAME},null,null,null)) {
                        if(cursor!=null && cursor.moveToFirst())display=cursor.getString(0);
                    } catch(RuntimeException ignored) {}
                    final String name=display;
                    runOnUiThread(()->{
                        if(isDestroyed()||isFinishing())return;
                        Runnable cancel=()->{hubBusy=false;js("window.hubReceive?.('upload',null)");};
                        if(name==null){cancel.run();message("Не удалось прочитать название файла");return;}
                        final long at;
                        final boolean charge;
                        try {
                            JSONObject plan=new JSONObject(payload);
                            at=plan.optLong("at",0);
                            charge=plan.optBoolean("charging",false);
                        } catch (org.json.JSONException badPlan) {cancel.run();return;}
                        String hint=at==0?"":"\n\nНе ранее "+new java.util.Date(at)+" · безлимитная сеть"
                            +(charge?" · на зарядке":"")+". Отправится содержимое файла на момент запуска. Не изменяйте его.";
                        new android.app.AlertDialog.Builder(this).setTitle("Отправить в личный архив?")
                            .setMessage(name+"\n\nПроверьте имя, адрес и метаданные снимка. Сервер получит исходный файл."+hint)
                            .setPositiveButton(at==0?"Отправить":"Запланировать",(dialog,which)->{
                                if(at==0){contactHub(action,payload,uri);return;}
                                boolean ok=false;
                                try {ok=TransferJob.schedule(this,hub,uri,payload,at,charge);}
                                catch(RuntimeException ignored) {}
                                hubBusy=false;
                                String planned=ok?"{\"signed\":true,\"data\":{\"scheduled\":true}}":
                                    "{\"signed\":true,\"error\":\"Проверьте время и отмените прежнее задание, если оно есть.\"}";
                                js("window.hubReceive?.('upload',"+JSONObject.quote(planned)+")");
                            })
                            .setNegativeButton("Отмена",(dialog,which)->cancel.run())
                            .setOnCancelListener(dialog->cancel.run()).show();
                    });
                });
            } else contactHub(action,payload,uri);
            documentAction=null; documentPayload=null;
            return;
        }
        if (code==MEDIA && picker!=null) {
            ArrayList<Uri> uris=new ArrayList<>();
            if (uri!=null) uris.add(uri);
            else if (result==RESULT_OK && intent!=null && intent.getClipData()!=null) {
                for (int i=0;i<Math.min(multiPicker?12:1,intent.getClipData().getItemCount());i++)
                    uris.add(intent.getClipData().getItemAt(i).getUri());
            }
            uris.removeIf(u->u==null || !"content".equals(u.getScheme()));
            if (mediaPicker && !uris.isEmpty()) { media.clear(); media.addAll(uris); }
            picker.onReceiveValue(uris.isEmpty()?null:uris.toArray(new Uri[0]));
            picker=null;
            return;
        }
        if (code==CLIP) {
            final Uri source=clipSource;
            final long start=clipIn, end=clipOut;
            final int sound=clipSound;
            clipSource=null;
            if (source==null || uri==null) return;
            message("Сохраняю фрагмент MP4…");
            io.execute(()->{
                try {
                    String summary=Clip.export(getContentResolver(),source,uri,start,end,sound);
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
    private void readInstruction(String text) {
        if (!foreground) return;
        pendingStep=text;
        try {
            if (reader==null) {
                reader=new TextToSpeech(this,status->web.post(()->{
                    if (reader==null || isDestroyed()) return;
                    try {
                        if (status==TextToSpeech.SUCCESS && reader.getVoices()!=null) {
                            for (Voice voice:reader.getVoices()) {
                                if (!voice.isNetworkConnectionRequired() && "ru".equals(voice.getLocale().getLanguage()) &&
                                        !voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) &&
                                        reader.setVoice(voice)==TextToSpeech.SUCCESS) {
                                    readerReady=true;
                                    if (pendingStep!=null) readInstruction(pendingStep);
                                    return;
                                }
                            }
                        }
                    } catch (RuntimeException ignored) { /* Show installation guidance below. */ }
                    reader.shutdown(); reader=null;
                    message("Установите локальный русский голос в настройках синтеза речи Android");
                }));
            } else if (readerReady && reader.speak(text,TextToSpeech.QUEUE_FLUSH,null,"inspection")==TextToSpeech.ERROR) {
                message("Не удалось прочитать инструкцию");
            }
        } catch (RuntimeException e) { message("Синтез речи недоступен"); }
    }

    private void openVideo() {
        if (!foreground || !app.live() || fpv!=null) return;
        fpv=new LinearLayout(this); fpv.setOrientation(LinearLayout.VERTICAL); fpv.setBackgroundColor(Color.BLACK);
        telemetry=new TextView(this); telemetry.setTextColor(Color.WHITE); telemetry.setGravity(Gravity.CENTER);
        telemetry.setAutoSizeTextTypeUniformWithConfiguration(10,14,1,android.util.TypedValue.COMPLEX_UNIT_SP);
        fpv.addView(telemetry,-1,(int)(40*getResources().getDisplayMetrics().density));
        SurfaceView video=new SurfaceView(this);
        video.getHolder().addCallback(new SurfaceHolder.Callback() {
            @Override public void surfaceCreated(SurfaceHolder h) {}
            @Override public void surfaceChanged(SurfaceHolder h,int fmt,int w,int height) { app.holder(h,w,height); }
            @Override public void surfaceDestroyed(SurfaceHolder h) { app.holder(null,0,0); }
        });
        FrameLayout stage=new FrameLayout(this);
        Viewfinder overlay=new Viewfinder(this,thirds,portrait,video);
        stage.addView(video);
        stage.addView(overlay);
        stage.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
            int w=Math.min(r-l,(b-t)*16/9);
            if (w>0 && w!=video.getLayoutParams().width) {
                video.setLayoutParams(new FrameLayout.LayoutParams(w,w*9/16,Gravity.CENTER));
                overlay.setLayoutParams(new FrameLayout.LayoutParams(w,w*9/16,Gravity.CENTER));
            }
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

    @Override public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if(web!=null && level>=10)js("window.discardPreview?.()");
    }
    @Override protected void onResume() {
        super.onResume();
        if(lockEnabled()&&!unlocked) {authenticate(false);return;}
        foreground=true; app.active=this; web.onResume(); app.refresh(); reportHash();
        js("if(page==='media')window.refreshMediaFolder?.()");
    }
    @Override protected void onStop() {
        if(lockEnabled()&&!checkingLock) {
            unlocked=false;
            root.setVisibility(View.INVISIBLE);
        }
        super.onStop();
    }
    @Override protected void onPause() {
        foreground=false; app.pause(); closeVideo();
        pendingStep=null;
        if (readerReady && reader!=null) reader.stop();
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
        if (reader!=null) { reader.shutdown(); reader=null; }
        ready=false;
        if (hub!=null) { TransferJob.cancel(this,hub); hub.close(); }
        io.shutdownNow();
        if (picker!=null) picker.onReceiveValue(null);
        root.removeView(web); web.destroy(); super.onDestroy();
    }
}
