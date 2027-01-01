package app.skyshelf;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import org.json.JSONObject;
import java.util.UUID;

/** One explicitly selected file per session. Do not persist credentials or URI grants. */
public final class TransferJob extends JobService {
    private static final int ID=7219;
    private static TransferJob running;
    private static Task pending;
    private static String status="";

    private static final class Task {
        final String id=UUID.randomUUID().toString();
        final Hub owner, worker;
        final Uri file;
        final String request;
        final long at;
        Task(Hub session,Uri uri,String payload,long start) {
            owner=session;
            worker=session.forTransfer();
            file=uri;
            request=payload;
            at=start;
        }
    }

    static synchronized String status() { return status; }

    static synchronized boolean schedule(Context context,Hub session,Uri file,String request,long at,boolean charge) {
        long delay=at-System.currentTimeMillis();
        if(pending!=null || !valid(delay) || !"content".equals(file.getScheme()))return false;
        Task task=new Task(session,file,request,at);
        PersistableBundle args=new PersistableBundle();
        args.putString("task",task.id);
        JobInfo job=new JobInfo.Builder(ID,new ComponentName(context,TransferJob.class))
            .setMinimumLatency(delay).setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
            .setRequiresCharging(charge).setExtras(args).build();
        JobScheduler scheduler=context.getSystemService(JobScheduler.class);
        if(scheduler==null || scheduler.schedule(job)!=JobScheduler.RESULT_SUCCESS) return false;
        pending=task;
        status="Ожидание · "+new java.util.Date(at).toString();
        return true;
    }

    static boolean valid(long delay) { return delay>0 && delay<=12*60*60*1000L; }

    static synchronized void cancel(Context context,Hub owner) {
        if(pending!=null && pending.owner==owner) {
            Task task=pending;
            pending=null;
            running=null;
            status="Остановка запрошена. Проверьте архив.";
            JobScheduler scheduler=context.getSystemService(JobScheduler.class);
            if (scheduler!=null) scheduler.cancel(ID);
            new Thread(task.worker::close,"SkyShelfCancel").start();
        }
    }

    @Override public boolean onStartJob(JobParameters params) {
        final Task task;
        synchronized(TransferJob.class) {
            task=pending;
            if(task==null || running!=null || !task.id.equals(params.getExtras().getString("task"))) return false;
            if(System.currentTimeMillis()<task.at) {
                pending=null;
                status="Время телефона изменилось. Запланируйте отправку заново.";
                return false;
            }
            running=this;
            status="Отправка файла…";
        }
        new Thread(()->{
            String message;
            try {
                JSONObject result=new JSONObject(task.worker.run("upload",task.request,task.file));
                message=result.optString("error","");
                if(message.isEmpty())message="Файл отправлен. SHA-256 совпадает.";
            } catch(Exception error) { message="Сбой отправки. Повторите вручную."; }
            task.worker.close();
            final String completed=message;
            new Handler(Looper.getMainLooper()).post(()->{
                synchronized(TransferJob.class) {
                    if(pending!=task || running!=this)return;
                    status=completed;
                    pending=null;
                    running=null;
                }
                jobFinished(params,false);
            });
        },"SkyShelfUpload").start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        synchronized(TransferJob.class) {
            Task task=pending;
            if(task!=null && task.id.equals(params.getExtras().getString("task")) && running==this){
                running=null;
                pending=null;
                status="Android остановил отправку. Повторите с тем же файлом.";
                new Thread(task.worker::close,"SkyShelfStop").start();
            }
        }
        return false;
    }
}
