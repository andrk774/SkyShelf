package app.skyshelf;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Collectors;

/** One small file per interruption. Different SDK processes never append to a common log. */
final class BootReport {
    static void record(File dir, String process, long time, String reason) {
        try {
            File file = File.createTempFile("sky-event-", ".log", dir);
            Files.write(file.toPath(), (time+"\t"+process+"\t"+reason).getBytes(StandardCharsets.UTF_8));
            File[] files = files(dir);
            for (int i=24; i<files.length; i++) Files.deleteIfExists(files[i].toPath());
        } catch (IOException ignored) { /* Never block offline access on a full disk. */ }
    }
    private static File[] files(File dir) {
        File[] entries = dir.listFiles((d,n)->n.startsWith("sky-event-") && n.endsWith(".log"));
        if (entries==null) return new File[0];
        Arrays.sort(entries,Comparator.comparingLong(File::lastModified).reversed());
        return entries;
    }
    static void expire(File dir,long now) {
        for(File f:files(dir))if(now-f.lastModified()>30L*86400000){
            try {Files.deleteIfExists(f.toPath());} catch(IOException ignored) {}
        }
    }
    static List<String> history(File dir) {
        expire(dir,System.currentTimeMillis());
        return Arrays.stream(files(dir)).map(file->{
            try { return new String(Files.readAllBytes(file.toPath()),StandardCharsets.UTF_8); }
            catch (IOException ignored) { return ""; }
        }).filter(s->s.split("\t").length==3).collect(Collectors.toList());
    }
}
