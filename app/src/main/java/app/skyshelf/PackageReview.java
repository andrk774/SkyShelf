package app.skyshelf;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.zip.ZipFile;
import org.json.JSONObject;

/** Local metadata preflight. Never installs, extracts or runs the selected APK. */
@SuppressWarnings("deprecation")
final class PackageReview {
    private static final long LIMIT=512L*1024*1024;

    private static Set<Signature> signers(PackageInfo info) {
        Signature[] signatures=Build.VERSION.SDK_INT>=28 && info.signingInfo!=null
            ? info.signingInfo.getApkContentsSigners() : info.signatures;
        return signatures==null ? new HashSet<>() : new HashSet<>(Arrays.asList(signatures));
    }
    private static long version(PackageInfo info) {
        return Build.VERSION.SDK_INT>=28 ? info.getLongVersionCode() : info.versionCode;
    }
    static String inspect(Context ctx, Uri uri) throws Exception {
        if(!"content".equals(uri.getScheme())) throw new IOException("Нужен системный выбор файла");
        File temp=File.createTempFile("sky-review-", ".apk",ctx.getCacheDir());
        try {
            long limit=Math.min(LIMIT,temp.getUsableSpace()-64L*1024*1024);
            try(InputStream src=ctx.getContentResolver().openInputStream(uri);
                FileOutputStream dst=new FileOutputStream(temp)) {
                if(src==null) throw new IOException();
                byte[] buf=new byte[65536];
                for(int n; (n=src.read(buf))!=-1;) {
                    if((limit-=n)<0 || Thread.currentThread().isInterrupted()) throw new IOException();
                    dst.write(buf,0,n);
                }
            }
            PackageManager manager=ctx.getPackageManager();
            int flags=(Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES)
                |PackageManager.GET_META_DATA|PackageManager.GET_PERMISSIONS;
            PackageInfo pkg=manager.getPackageArchiveInfo(temp.getPath(),flags);
            if(pkg==null || pkg.applicationInfo==null ||
                !pkg.packageName.matches("app[.]skyshelf([.]v[45])?")) return JSONObject.quote("Выберите подписанный APK SkyShelf.");
            Set<String> abis=new HashSet<>();
            try(ZipFile zip=new ZipFile(temp)) {
                zip.stream().map(entry->entry.getName()).filter(n->n.matches("lib/[^/]+/[^/]+[.]so"))
                    .forEach(n->abis.add(n.split("/")[1]));
            }
            boolean internet=pkg.requestedPermissions!=null &&
                Arrays.asList(pkg.requestedPermissions).contains(android.Manifest.permission.INTERNET);
            String family=pkg.packageName.endsWith(".v4")?"4":pkg.packageName.endsWith(".v5")?"5":"—";
            String prefix=family.equals("—")?(internet?"Hub":"Offline"):"MSDK "+family;
            StringBuilder text=new StringBuilder(prefix+" "+pkg.versionName+" · "+pkg.packageName);
            int min=pkg.applicationInfo.minSdkVersion;
            text.append("\nМинимальный API ").append(min).append(Build.VERSION.SDK_INT<min?" · обновите Android":" · подходит");
            text.append("\nABI · ").append(abis.isEmpty()?"без нативных библиотек":String.join(", ",abis));
            if(!abis.isEmpty() && java.util.Collections.disjoint(abis,Arrays.asList(Build.SUPPORTED_ABIS)))
                text.append(" · не подходит");
            if(!family.equals("—")) {
                String key=pkg.applicationInfo.metaData==null?null:pkg.applicationInfo.metaData.getString("com.dji.sdk.API_KEY");
                text.append("\nКлюч DJI · ").append(key==null||key.trim().isEmpty()?"не задан":"задан");
                long page=android.system.Os.sysconf(android.system.OsConstants._SC_PAGESIZE);
                text.append("\nПамять · ").append(switch(DjiStartup.choose(true,Build.VERSION.SDK_INT,page)) {
                    case NATIVE -> "4 КБ";
                    case COMPAT -> "16 КБ, требуется режим совместимости";
                    default -> "размер страницы не поддерживается";
                });
                text.append("\nДля первой регистрации нужны сеть и действующий ключ.");
            }
            Set<Signature> next=signers(pkg);
            if(next.isEmpty()) text.append("\nПодпись не подтверждена");
            try {
                PackageInfo installed=manager.getPackageInfo(pkg.packageName,flags);
                text.append("\nУстановлена версия ").append(installed.versionName);
                if(version(pkg)<version(installed))text.append(" · понижение версии");
                if(!next.isEmpty())text.append(signers(installed).equals(next)
                    ?"\nПодписи совпадают":"\nПодписи различаются. Обновление возможно только при допустимой ротации ключей.");
            } catch(PackageManager.NameNotFoundException ignored) { text.append("\nТакой пакет не установлен в профиле"); }
            return JSONObject.quote(text.append("\nОкончательное решение принимает установщик Android.").toString());
        } finally { java.nio.file.Files.deleteIfExists(temp.toPath()); }
    }
}
