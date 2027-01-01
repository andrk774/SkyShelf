package app.skyshelf;
import java.nio.file.Files;
import java.io.File;
public final class BootReportTest {
    public static void main(String[] args) throws Exception {
        File dir=Files.createTempDirectory("sky-boot").toFile();
        File other=File.createTempFile("other",".log",dir);
        BootReport.record(dir,"app",100,"LinkageError");
        BootReport.record(dir,"app:csdk",200,"interrupted");
        if (!BootReport.history(dir).contains("200\tapp:csdk\tinterrupted")) throw new AssertionError();
        for(int i=0;i<40;i++) BootReport.record(dir,"app",i,"abort");
        if(BootReport.history(dir).size()!=24||!other.exists()) throw new AssertionError();
        BootReport.expire(dir,System.currentTimeMillis()+31L*86400000);
        if(!BootReport.history(dir).isEmpty()||!other.exists())throw new AssertionError();
        for(File f:dir.listFiles())Files.delete(f.toPath());
        Files.delete(dir.toPath());
    }
}
