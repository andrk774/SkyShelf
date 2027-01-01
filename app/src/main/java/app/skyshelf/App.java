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
    private final Link driver = new Driver();
    private boolean started, failed, scheduled;
    private String state;
    MainActivity active;
    String family() { return driver.family(); }
    private boolean installed;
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
            DjiStartup mode = DjiStartup.choose(readKey(), Build.VERSION.SDK_INT, page);
            File marker = mode == DjiStartup.COMPAT && Build.VERSION.SDK_INT >= 36
                ? DjiStartup.marker(getNoBackupFilesDir(), Application.getProcessName()) : null;
            installed = mode.install(marker, () -> driver.install(this));
            state = switch (mode) {
                case NO_KEY -> "Для этой сборки не задан ключ DJI";
                case UNSUPPORTED -> page == 16384
                    ? "Для связи с DJI при страницах 16 КБ нужен Android 16 или новее"
                    : "Размер страницы памяти не поддерживается SDK. Доступен автономный режим";
                case NATIVE -> "Подключите пульт";
                case COMPAT -> installed ? "Подключите пульт · режим совместимости 16 КБ"
                    : "Предыдущая загрузка DJI прервалась. Этот запуск автономный";
            };
        } catch (IOException | RuntimeException | LinkageError e) {
            unavailable(e);
        }
    }

    private void unavailable(Throwable e) {
        failed = true;
        data.clear();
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
                out.put("family", family());
                out.put("available", available());
                active.receive(new JSONObject(out));
            }
        }, 200);
    }
    @Override public void sample(String field, Object value) {
        main.post(() -> {
            if (!available()) return;
            if ("connected".equals(field) && !Boolean.TRUE.equals(value)) data.clear();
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
    boolean live() { return Boolean.TRUE.equals(data.get("connected")); }
    void command(String action) {
        if (!live() || active == null || !active.hasWindowFocus()) { result("Нет активного подключения"); return; }
        if (!action.matches("photo|record|stop|center|down")) return;
        boolean gimbal = action.equals("center") || action.equals("down");
        if (!Boolean.TRUE.equals(data.get(gimbal ? "gimbal":"camera"))) {
            result(gimbal ? "Подвес недоступен" : "Камера недоступна"); return;
        }
        try { driver.command(action); }
        catch (RuntimeException | LinkageError e) { result("Команда недоступна"); }
    }
    void holder(SurfaceHolder surface, int w, int h) {
        if (!started || failed) return;
        try { driver.holder(surface,w,h); }
        catch (RuntimeException | LinkageError e) { result("Видеопоток недоступен"); }
    }
    void refresh() { update(); }
    void pause() { if (started && !failed) driver.onPause(); }
}
