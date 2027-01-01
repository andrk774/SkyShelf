package app.skyshelf.check;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;

import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;

/** Run only in the disposable emulator against two identically test-signed APKs. */
public final class UpgradeTest extends Instrumentation {
    private boolean seed;
    @Override public void onCreate(Bundle args) {
        super.onCreate(args);
        seed = "seed".equals(args.getString("mode"));
        start();
    }
    private WebView find(View v) {
        if (v instanceof WebView) return (WebView)v;
        if (v instanceof ViewGroup group) {
            for (int i=0; i<group.getChildCount(); i++) {
                WebView found=find(group.getChildAt(i));
                if (found!=null) return found;
            }
        }
        return null;
    }

    @Override public void onStart() {
        Bundle result=new Bundle();
        try {
            Intent open=new Intent(Intent.ACTION_MAIN)
                .setClassName("app.skyshelf","app.skyshelf.MainActivity")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Activity activity=startActivitySync(open);
            String script="(()=>{if(typeof loaded==='undefined'||!loaded)return false;"
                +(seed
                    ? "if(localStorage.getItem('tracks'))return false;localStorage.setItem('tracks',JSON.stringify([{name:'Upgrade fixture',rows:[[123456,51,12,10,1,90,12,25,9,-45]]}]));return true;"
                    : "go('log');return historyRows.length===1&&historyRows[0].name==='Upgrade fixture'&&historyRows[0].rows[0][5]===90&&document.getElementById('tracks').textContent.includes('Upgrade fixture');")
                +"})()";
            for (int i=0;i<60;i++) {
                ArrayBlockingQueue<String> response=new ArrayBlockingQueue<>(1);
                runOnMainSync(()->{
                    WebView view=find(activity.getWindow().getDecorView());
                    if(view!=null) view.evaluateJavascript(script,response::offer);
                });
                if ("true".equals(response.poll(2,TimeUnit.SECONDS))) {
                    Thread.sleep(1500);
                    result.putString("sky_upgrade",seed?"seeded":"verified");
                    finish(Activity.RESULT_OK,result);
                    return;
                }
                Thread.sleep(500);
            }
            result.putString("failure","WebView/journal did not become ready");
        } catch(Exception failure) {
            result.putString("failure",failure.toString());
        }
        finish(Activity.RESULT_CANCELED,result);
    }
}
