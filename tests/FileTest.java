package app.skyshelf;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
public final class FileTest {
    public static void main(String[] args) throws Exception {
        String sha=Files.digest(new ByteArrayInputStream("abc".getBytes(StandardCharsets.US_ASCII)));
        if (!sha.equals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"))
            throw new AssertionError(sha);
        if (!Files.official("https://dl.djicdn.com/downloads/phantom_3/en/")) throw new AssertionError();
        for (String host:new String[]{"support.dji.com","enterprise.dji.com","ag.dji.com","enterprise-insights.dji.com"})
            if (!Files.official("https://"+host+"/")) throw new AssertionError(host);
        for (String bad:new String[]{"https://support.dji.com.example.org/","https://doi.org/","https://ag.dji.com@invalid.org/","javascript:void(0)","file:///sdcard/a","http://www.dji.com/",
                "https://www.dji.com.evil.invalid","https://www.dji.com@evil.invalid","https://www.dji.com:4321"})
            if (Files.official(bad)) throw new AssertionError(bad);
        for (String page : new String[]{"index.html", "compat.html"}) {
            String markup = java.nio.file.Files.readString(java.nio.file.Path.of("app/src/main/assets", page));
            var refs = java.util.regex.Pattern.compile("(?:src|href)=\"([^\"]+)\"").matcher(markup);
            while (refs.find())
                if (!Files.localAsset(refs.group(1))) throw new AssertionError("WebView blocked " + refs.group(1));
        }
        for (String other : new String[]{"../sensors.js", "script.js", "/index.html", "sensors.js?x", "sensors.json"})
            if (Files.localAsset(other)) throw new AssertionError(other);
        System.out.println("OK · SHA-256, URL validation and WebView asset access");
    }
}
