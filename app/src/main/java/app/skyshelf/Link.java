package app.skyshelf;

import android.app.Application;
import android.view.Surface;

/** Only the active Android build variant can supply a Driver. All values are live observations. */
abstract class Link {
    interface Listener {
        void status(String message);
        void sample(String field, Object value);
        void result(String message);
        default void commandResult(String message) { result(message); }
    }
    // sample keys: connected (Boolean), model (String), battery (Integer percent), voltage (Double V),
    // temp (Double C), altitude (Double m), satellites (Integer), speed (Double m/s),
    // lat/lon (Double degrees), pitch (Double gimbal degrees), recording (Boolean),
    // camera/gimbal/video (Boolean availability), null clears any single field.
    abstract String family(); // "4", "5", "—"
    abstract void install(Application app); // invoked from Application.attachBaseContext, AFTER super
    abstract void start(Application app, Listener listener); // once, after runtime permissions granted
    void retry() {} // explicit reconnect, without installing or initializing the SDK twice
    void onPause() {} // invalidate only unsent capture steps, leave ongoing recordings alone
    void holder(android.view.SurfaceHolder holder, int w, int h) { surface(holder == null ? null : holder.getSurface(), w, h); }
    abstract void surface(Surface surface, int width, int height); // null detaches
    abstract void command(String action); // photo, record, stop, center, down
}
