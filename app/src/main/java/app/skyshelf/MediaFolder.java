package app.skyshelf;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;

/** Read-only SAF bookmark for the app's media picker. Called on MainActivity's I/O executor. */
final class MediaFolder {
    private static final int READ = Intent.FLAG_GRANT_READ_URI_PERMISSION;
    private static final String KEY = "media_tree";
    private final ContentResolver resolver;
    private final SharedPreferences preferences;

    MediaFolder(Context context) {
        resolver = context.getContentResolver();
        preferences = context.getSharedPreferences("media-folder", Context.MODE_PRIVATE);
    }

    private Uri saved() {
        String value = preferences.getString(KEY, null);
        return value == null ? null : Uri.parse(value);
    }

    private boolean granted(Uri uri) {
        for (UriPermission grant : resolver.getPersistedUriPermissions()) {
            if (grant.isReadPermission() && grant.getUri().equals(uri)) return true;
        }
        return false;
    }

    private Uri directory(Uri tree) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
    }

    private String title(Uri uri) {
        if (!granted(uri)) return null;
        String[] fields = {Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE};
        try (Cursor rows = resolver.query(directory(uri), fields, null, null, null)) {
            if (rows == null || !rows.moveToFirst() || !Document.MIME_TYPE_DIR.equals(rows.getString(1)))
                return null;
            String name = rows.getString(0);
            return name == null || name.isEmpty() ? "Папка медиа" : name;
        }
    }

    private boolean release(Uri uri) {
        if (uri == null) return true;
        try {
            if (granted(uri)) resolver.releasePersistableUriPermission(uri, READ);
            return true;
        } catch (RuntimeException ignored) { return false; }
    }

    boolean forget() {
        return release(saved()) && preferences.edit().remove(KEY).commit();
    }

    boolean remember(Uri selected, int flags) {
        if (selected == null || !ContentResolver.SCHEME_CONTENT.equals(selected.getScheme())
                || !DocumentsContract.isTreeUri(selected) || (flags & READ) == 0) return false;
        Uri old = saved();
        boolean acquired = false;
        try {
            resolver.takePersistableUriPermission(selected, READ);
            acquired = true;
            if (title(selected) == null || !preferences.edit().putString(KEY, selected.toString()).commit())
                return false;
            acquired = false;
            return selected.equals(old) || release(old);
        } catch (RuntimeException unavailable) {
            return false;
        } finally {
            if (acquired && !selected.equals(old)) release(selected);
        }
    }

    // Do not expose a content URI or enumerate the directory through the JavaScript bridge.
    String status(Intent picker) {
        Uri uri = saved();
        if (uri == null) return "";
        try {
            String label = title(uri);
            if (label == null) return null;
            if (picker != null) picker.putExtra(DocumentsContract.EXTRA_INITIAL_URI, directory(uri));
            return label;
        } catch (RuntimeException unavailable) { return null; }
    }
}
