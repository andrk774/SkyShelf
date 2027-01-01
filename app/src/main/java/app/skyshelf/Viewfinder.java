package app.skyshelf;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.view.View;
import android.view.ScaleGestureDetector;
import android.view.GestureDetector;
import android.view.MotionEvent;
import org.json.JSONObject;
import java.util.Locale;

/** Overlay on a sibling view. No drawing or scaling on the SDK's SurfaceHolder. */
final class Viewfinder extends View {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final boolean thirds, portrait;
    private final ScaleGestureDetector pinch;
    private final GestureDetector taps;
    private float scale = 1;
    Viewfinder(Context context, boolean thirds, boolean portrait, View video) {
        super(context);
        this.thirds = thirds;
        this.portrait = portrait;
        pinch = new ScaleGestureDetector(context, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
            @Override public boolean onScale(ScaleGestureDetector detector) {
                zoom(video, scale * detector.getScaleFactor(), detector.getFocusX(), detector.getFocusY());
                return true;
            }
        });
        pinch.setQuickScaleEnabled(false);
        taps = new GestureDetector(context, new GestureDetector.SimpleOnGestureListener() {
            @Override public boolean onDown(MotionEvent event) { return true; }
            @Override public boolean onDoubleTap(MotionEvent event) {
                zoom(video, 1, 0, 0);
                return true;
            }
        });
    }
    private void zoom(View video, float value, float x, float y) {
        scale = Math.max(1, Math.min(3, value));
        video.setPivotX(Math.max(0, Math.min(video.getWidth(), x)));
        video.setPivotY(Math.max(0, Math.min(video.getHeight(), y)));
        video.setScaleX(scale);
        video.setScaleY(scale);
        invalidate();
    }
    @Override public boolean onTouchEvent(MotionEvent event) {
        pinch.onTouchEvent(event);
        taps.onTouchEvent(event);
        return true;
    }

    @Override protected void onDraw(Canvas canvas) {
        float w = getWidth(), h = getHeight(), margin = (w - h * 9 / 16) / 2;
        if (scale > 1) {
            paint.setStyle(Paint.Style.FILL);
            paint.setTextSize(14 * getResources().getDisplayMetrics().density);
            paint.setColor(0xc0000000);
            canvas.drawRect(0, 0, w, paint.getTextSize() * 2, paint);
            paint.setColor(Color.WHITE);
            canvas.drawText(String.format(Locale.ROOT, "Просмотр ×%.1f · два касания для сброса", scale),
                    8, paint.getTextSize() * 1.35f, paint);
            return;
        }
        if (portrait) {
            paint.setColor(0x66000000);
            paint.setStyle(Paint.Style.FILL);
            canvas.drawRect(0, 0, margin, h, paint);
            canvas.drawRect(w-margin, 0, w, h, paint);
        }
        paint.setStyle(Paint.Style.STROKE);
        for (int pass=0; pass<2; pass++) {
            paint.setStrokeWidth(pass==0 ? 3f : 1.5f);
            paint.setColor(pass==0 ? 0x80000000 : Color.WHITE);
            if (portrait) canvas.drawRect(margin, 0, w-margin, h, paint);
            if (thirds) for (int i=1; i<=2; i++) {
                canvas.drawLine(w*i/3, 0, w*i/3, h, paint);
                canvas.drawLine(0, h*i/3, w, h*i/3, paint);
            }
        }
    }

    static String text(JSONObject data, String keys) {
        StringBuilder s = new StringBuilder(data.optBoolean("recording") ? "● REC   " : "");
        if (!data.optBoolean("video")) s.append("Ожидание видео  ");
        JSONObject stamps = data.optJSONObject("stamps");
        for (String key : keys.split(",")) {
            String label = switch (key) {
                case "battery" -> "АКБ %";
                case "satellites" -> "GPS";
                case "temp" -> "°C";
                case "altitude" -> "м от старта";
                case "speed" -> "м/с";
                case "voltage" -> "В";
                case "pitch" -> "° подвес";
                case "heading" -> "° курс";
                default -> null;
            };
            if (label == null) continue;
            double n = data.optDouble(key);
            boolean old = stamps != null && data.optLong("elapsed") - stamps.optLong(key) > 3000;
            s.append(label).append(' ').append(!Double.isFinite(n) || old ? "—" :
                String.format(Locale.ROOT, n == Math.rint(n) ? "%.0f" : "%.1f", n)).append("  ");
        }
        return s.toString();
    }
}
