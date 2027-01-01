package app.skyshelf;

import java.io.File;
import static app.skyshelf.DjiStartup.*;

public final class DjiStartupTest {
    static void check(DjiStartup expected, boolean key, int api, long page) {
        DjiStartup actual = choose(key, api, page);
        if (expected != actual) throw new AssertionError(api + "/" + page + "/" + key + ": " + actual);
    }

    public static void main(String[] args) throws Exception {
        check(NATIVE, true, 26, 4096);
        check(NATIVE, true, 36, 4096);
        check(COMPAT, true, 36, 16384);
        check(COMPAT, true, 37, 16384);
        check(UNSUPPORTED, true, 35, 16384);
        check(UNSUPPORTED, true, 36, -1);
        check(UNSUPPORTED, true, 36, 65536);
        check(NO_KEY, false, 35, 4096);
        check(NO_KEY, false, 36, 16384);
        check(NO_KEY, false, 35, 16384);
        File dir = java.nio.file.Files.createTempDirectory("skyshelf-test").toFile();
        File marker = DjiStartup.marker(dir, "app.skyshelf.v5");
        if (!marker.createNewFile()) throw new AssertionError("marker already exists");
        Runnable unexpected = () -> { throw new AssertionError("unexpected SDK load"); };
        if (NO_KEY.install(marker, unexpected) || UNSUPPORTED.install(marker, unexpected))
            throw new AssertionError("SDK unavailable");
        // A secondary service can start while the main process is still loading.
        File service = DjiStartup.marker(dir, "app.skyshelf.v5:csdk_uav1_service");
        if (!COMPAT.install(service, () -> {
            if (!marker.exists() || !service.exists()) throw new AssertionError("process collision");
        }) || !marker.exists() || service.exists()) throw new AssertionError("lost main marker");
        if (COMPAT.install(marker, unexpected) || marker.exists())
            throw new AssertionError("unclean startup must skip one launch");
        int[] calls = {0};
        if (!COMPAT.install(marker, () -> {
            if (!marker.isFile()) throw new AssertionError("missing crash marker");
            calls[0]++;
        }) || marker.exists()) throw new AssertionError("successful compatibility load");
        if (!NATIVE.install(null, () -> calls[0]++) || calls[0] != 2)
            throw new AssertionError("normal 4 KiB startup");
        try {
            COMPAT.install(marker, () -> { throw new UnsatisfiedLinkError(); });
            throw new AssertionError("linkage failure hidden");
        } catch (UnsatisfiedLinkError expected) {
            if (marker.exists()) throw new AssertionError("recoverable failure left a stale marker");
        }
        java.nio.file.Files.delete(dir.toPath());
        System.out.println("OK · DJI startup, page sizes and missing keys");
    }
}
