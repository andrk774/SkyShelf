package app.skyshelf;

import android.app.Application;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.system.Os;
import android.system.OsConstants;
import android.view.SurfaceHolder;
import org.json.JSONObject;
import java.io.File;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;

public final class App extends Application implements Link.Listener {
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<String,Object> data = new HashMap<>();
    // Milliseconds since boot. Keep field timestamps independent of WebView batching.
    private final Map<String,Long> stamps = new HashMap<>();
    private String cameraTask, cameraResponse;
    private final Link driver = new Driver();
    private boolean started, failed, scheduled;
    private String state;
    MainActivity active;
    String family() { return driver.family(); }
    private boolean installed;
    private volatile boolean loadedKey;
    private String processName() {
        return Build.VERSION.SDK_INT >= 28 ? Application.getProcessName() : getPackageName();
    }
    File offlineMarker() { return new File(getNoBackupFilesDir(),"sky-local-only"); }

    @SuppressWarnings("deprecation")
    String report(boolean hub) {
        Map<String,Object> result = new HashMap<>();
        result.put("api",Build.VERSION.SDK_INT);
        int revision=getResources().getIdentifier("source_revision","string",getPackageName());
        if(revision!=0)result.put("revision",getString(revision));
        result.put("android",Build.VERSION.RELEASE);
        result.put("abi",String.join(", ",Build.SUPPORTED_ABIS));
        result.put("page",Os.sysconf(OsConstants._SC_PAGESIZE));
        result.put("family",family());
        result.put("key",loadedKey);
        result.put("loaded",installed);
        result.put("offline",offlineMarker().exists());
        result.put("package",getPackageName());
        result.put("flavor","—".equals(family()) ? (hub ? "Hub":"Offline"):"MSDK "+family());
        result.put("history",BootReport.history(getNoBackupFilesDir()));
        result.put("availableBytes",getFilesDir().getUsableSpace());
        try {
            PackageManager manager=getPackageManager();
            android.content.pm.PackageInfo pkg=manager.getPackageInfo(getPackageName(),PackageManager.GET_PERMISSIONS);
            result.put("version",pkg.versionName);
            java.util.List<String> granted=new java.util.ArrayList<>();
            if(pkg.requestedPermissions!=null) for(String name:pkg.requestedPermissions) {
                if(checkSelfPermission(name)==PackageManager.PERMISSION_GRANTED) granted.add(name);
            }
            result.put("granted",granted);
            result.put("documents",new android.content.Intent(android.content.Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(android.content.Intent.CATEGORY_OPENABLE).setType("*/*").resolveActivity(manager)!=null);
            android.content.pm.PackageInfo view=android.webkit.WebView.getCurrentWebViewPackage();
            if(view!=null)result.put("webview",view.versionName);
            long bytes=0;
            try(java.util.zip.ZipFile apk=new java.util.zip.ZipFile(getPackageCodePath())) {
                java.util.Enumeration<? extends java.util.zip.ZipEntry> entries=apk.entries();
                while(entries.hasMoreElements()){
                    java.util.zip.ZipEntry item=entries.nextElement();
                    if(item.getName().startsWith("lib/") && item.getName().endsWith(".so")) bytes+=item.getSize();
                }
            }
            result.put("libs",bytes);
        } catch (IOException | RuntimeException | PackageManager.NameNotFoundException ignored) {}
        return new JSONObject(result).toString();
    }
    boolean available() { return installed && !failed; }
    private boolean readKey() {
        try {
            String key = getPackageManager().getApplicationInfo(getPackageName(),
                PackageManager.GET_META_DATA).metaData.getString("com.dji.sdk.API_KEY");
            return key != null && !key.trim().isEmpty();
        } catch (Exception e) { return false; }
    }

    @Override protected void attachBaseContext(Context context) {
        super.attachBaseContext(context);
        if ("—".equals(family())) {
            state = "Автономная версия";
            return;
        }
        try {
            long page = Os.sysconf(OsConstants._SC_PAGESIZE);
            loadedKey=readKey();
            DjiStartup mode = DjiStartup.choose(loadedKey, Build.VERSION.SDK_INT, page);
            if (offlineMarker().exists()) {
                state="Автономный запуск выбран владельцем";
                return;
            }
            File marker = mode == DjiStartup.COMPAT && Build.VERSION.SDK_INT >= 36
                ? DjiStartup.marker(getNoBackupFilesDir(), Application.getProcessName()) : null;
            if (marker!=null && marker.exists()) {
                BootReport.record(getNoBackupFilesDir(),processName(),marker.lastModified(),"interrupted");
            }
            installed = mode.install(marker, () -> driver.install(this));
            state = switch (mode) {
                case NO_KEY -> "Для этой сборки не задан ключ DJI";
                case UNSUPPORTED -> page == 16384
                    ? "Автономный режим · для DJI при страницах 16 КБ нужен Android 16 или новее"
                    : "Размер страницы памяти не поддерживается SDK. Доступен автономный режим";
                case NATIVE -> "Подключите пульт";
                case COMPAT -> installed ? "Подключите пульт · режим совместимости 16 КБ"
                    : "Предыдущая загрузка DJI прервалась. Этот запуск автономный";
            };
        } catch (IOException | RuntimeException | LinkageError e) {
            BootReport.record(getNoBackupFilesDir(),processName(),System.currentTimeMillis(),e.getClass().getSimpleName());
            unavailable(e);
        }
    }

    private void unavailable(Throwable e) {
        failed = true;
        data.clear();
        stamps.clear();
        state = "SDK недоступен · " + e.getClass().getSimpleName();
        update();
    }

    void start() {
        if (available()) {
            try {
                if (started) driver.retry();
                else { started = true; driver.start(this,this); }
            }
            catch (RuntimeException | LinkageError e) { unavailable(e); }
        }
        update();
    }
    private void update() {
        if (scheduled) return;
        scheduled = true;
        main.postDelayed(() -> {
            scheduled = false;
            if (active != null) {
                Map<String,Object> out = new HashMap<>(data);
                out.put("status", state);
                out.put("stamps", new JSONObject(stamps));
                out.put("elapsed", android.os.SystemClock.elapsedRealtime());
                if (cameraTask != null) {
                    out.put("lastCommand", cameraTask);
                    if (cameraResponse != null) out.put("commandResponse", cameraResponse);
                }
                out.put("family", family());
                out.put("available", available());
                active.receive(new JSONObject(out));
            }
        }, 200);
    }
    @Override public void sample(String field, Object value) {
        long arrived = android.os.SystemClock.elapsedRealtime();
        main.post(() -> {
            if (!available() || arrived < stamps.getOrDefault(field, 0L)) return;
            if ("connected".equals(field) && !Boolean.TRUE.equals(value)) {
                data.clear();
                stamps.clear();
                cameraTask = cameraResponse = null;
            }
            stamps.put(field, arrived);
            if (value == null || (value instanceof Number && !Double.isFinite(((Number)value).doubleValue())))
                data.remove(field);
            else data.put(field,value);
            update();
        });
    }
    @Override public void status(String message) { main.post(() -> { if (available()) { state = message; update(); } }); }
    @Override public void result(String message) {
        main.post(() -> { if (active != null) active.message(message); });
    }
    @Override public void commandResult(String message) {
        main.post(() -> {
            if (cameraTask != null && cameraResponse == null) {
                cameraResponse = message;
                update();
            }
            if (active != null) active.message(message);
        });
    }
    boolean live() { return Boolean.TRUE.equals(data.get("connected")); }
    void command(String action) {
        if (!live() || active == null || !active.hasWindowFocus()) { result("Нет активного подключения"); return; }
        if (!action.matches("photo|record|stop|center|down")) return;
        boolean gimbal = action.equals("center") || action.equals("down");
        if (!Boolean.TRUE.equals(data.get(gimbal ? "gimbal":"camera"))) {
            result(gimbal ? "Подвес недоступен" : "Камера недоступна"); return;
        }
        if (cameraTask != null && cameraResponse == null) { result("Дождитесь ответа DJI"); return; }
        cameraTask = action;
        cameraResponse = null;
        update();
        try { driver.command(action); }
        catch (RuntimeException | LinkageError e) { commandResult("Команда недоступна"); }
    }
    void holder(SurfaceHolder surface, int w, int h) {
        if (!started || failed) return;
        try { driver.holder(surface,w,h); }
        catch (RuntimeException | LinkageError e) { result("Видеопоток недоступен"); }
    }
    void refresh() { update(); }
    void pause() { if (started && !failed) driver.onPause(); }
}
