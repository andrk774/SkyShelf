package app.skyshelf;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;

final class Files {
    static boolean localAsset(String file) {
        return file.matches("(index|compat)[.]html|(style|desk|equipment|research|journal|training|sensors|planner)[.]css|(language|compat|app|sync|core|desk|privacy|training|equipment|research|journal|sensors|planner)[.]js|drone[.]svg|(models|updates|firmware|research-data)[.]json");
    }
    static boolean official(String url) {
        try {
            URI u = URI.create(url);
            return "https".equals(u.getScheme()) && u.getRawUserInfo() == null && u.getPort() == -1 &&
                Arrays.asList("www.dji.com","developer.dji.com","dl.djicdn.com","terra-1-g.djicdn.com",
                "support.dji.com","enterprise.dji.com","enterprise-insights.dji.com","ag.dji.com",
                "docs.djicdn.com","mydjiflight.dji.com","www-dl.djicdn.com").contains(u.getHost());
        } catch (RuntimeException e) { return false; }
    }
    static String digest(InputStream in) throws IOException, NoSuchAlgorithmException {
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[65536];
        long total = 0;
        for (int n; (n = in.read(buf)) != -1;) {
            total += n;
            if (total > 256L*1024*1024 || Thread.currentThread().isInterrupted())
                throw new IOException("Размер превышает 256 МБ или чтение прервано");
            sha.update(buf,0,n);
        }
        StringBuilder out = new StringBuilder(64);
        for (byte b:sha.digest()) out.append(Integer.toHexString((b&255)+256).substring(1));
        return out.toString();
    }
}
