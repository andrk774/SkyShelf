package app.skyshelf;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;

/** Only the DJI variants opt into the per-app 16 KiB compatibility mode (API 36+). */
enum DjiStartup {
    NO_KEY, UNSUPPORTED, NATIVE, COMPAT;

    static DjiStartup choose(boolean key, int api, long pageSize) {
        if (!key) return NO_KEY;
        if (pageSize == 4096) return NATIVE;
        if (pageSize == 16384 && api >= 36) return COMPAT;
        return UNSUPPORTED;
    }

    static File marker(File directory, String process) {
        // MSDK 5 can start its CSDK services in two private processes.
        return new File(directory, "dji-load-" + process + ".pending");
    }

    boolean install(File marker, Runnable load) throws IOException {
        if (this == NO_KEY || this == UNSUPPORTED) return false;
        if (this == NATIVE) {
            load.run();
            return true;
        }
        // A native process abort cannot be caught in Java. Leave one clean launch
        // for the user to access their data if the previous load was interrupted.
        if (!marker.createNewFile()) {
            Files.delete(marker.toPath());
            return false;
        }
        try {
            load.run();
            return true;
        } finally {
            Files.deleteIfExists(marker.toPath());
        }
    }
}
