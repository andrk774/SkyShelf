package app.skyshelf;
import android.app.Application;
import android.view.Surface;
final class Driver extends Link {
    String family() { return "—"; }
    void install(Application app) {}
    void start(Application app, Listener listener) { listener.status("Автономная сборка"); }
    void surface(Surface surface, int width, int height) {}
    void command(String action) {}
}
