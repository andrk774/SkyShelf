package app.skyshelf;

import android.content.ContentResolver;
import android.content.res.AssetFileDescriptor;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.system.Os;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONException;

import java.io.FileDescriptor;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.Locale;

/** Worker-thread MP4 remux of a user-selected video into a new, seekable SAF document. */
final class Clip {
    private Clip() {}

    private static boolean audioFormat(String mime) {
        return MediaFormat.MIMETYPE_AUDIO_AAC.equals(mime)
                || MediaFormat.MIMETYPE_AUDIO_AMR_NB.equals(mime)
                || MediaFormat.MIMETYPE_AUDIO_AMR_WB.equals(mime);
    }

    // Match the exporter exactly, including selection of the first video track.
    private static long previousFrame(MediaExtractor video, long ms) throws IOException {
        video.seekTo(ms * 1000, MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
        long start = video.getSampleTime();
        if (start < 0 || (video.getSampleFlags() & MediaExtractor.SAMPLE_FLAG_SYNC) == 0)
            throw new IOException("Нет доступного начального ключевого кадра");
        return start;
    }

    static JSONObject inspect(ContentResolver resolver, Uri input, long startMs)
            throws IOException, JSONException {
        if (startMs < 0 || startMs > Long.MAX_VALUE / 1000 || !"content".equals(input.getScheme()))
            throw new IOException("Неверное время или файл");
        try (AssetFileDescriptor source = resolver.openAssetFileDescriptor(input, "r")) {
            if (source == null) throw new IOException("Нет доступа к источнику");
            MediaExtractor video = new MediaExtractor();
            try {
                video.setDataSource(source);
                JSONArray audio = new JSONArray();
                int picture = -1;
                for (int i = 0; i < video.getTrackCount(); i++) {
                    MediaFormat track = video.getTrackFormat(i);
                    String mime = track.getString(MediaFormat.KEY_MIME);
                    if (mime == null) continue;
                    if (mime.startsWith("video/") && picture < 0) picture = i;
                    if (audioFormat(mime)) audio.put(new JSONObject().put("index",i)
                            .put("language",track.getString(MediaFormat.KEY_LANGUAGE)).put("mime",mime));
                }
                if (picture < 0) throw new IOException("Видеодорожка не найдена");
                video.selectTrack(picture);
                MediaFormat format = video.getTrackFormat(picture);
                JSONObject result = new JSONObject().put("start",previousFrame(video,startMs)/1000000d)
                        .put("mime",format.getString(MediaFormat.KEY_MIME)).put("audio",audio);
                if (format.containsKey(MediaFormat.KEY_FRAME_RATE)) {
                    try { result.put("fps",format.getInteger(MediaFormat.KEY_FRAME_RATE)); }
                    catch (ClassCastException ex) { result.put("fps",format.getFloat(MediaFormat.KEY_FRAME_RATE)); }
                }
                // Sort display timestamps before comparing frame lengths, including B-frames.
                long[] times = new long[120];
                int n = 0;
                while (n < times.length && video.getSampleTime() >= 0) {
                    checkCancelled();
                    times[n++] = video.getSampleTime();
                    if (!video.advance()) break;
                }
                if (n > 2) {
                    java.util.Arrays.sort(times,0,n);
                    long lo=Long.MAX_VALUE, hi=0;
                    for(int i=1;i<n;i++) {
                        long dt=times[i]-times[i-1];
                        if (dt > 0) { lo=Math.min(lo,dt); hi=Math.max(hi,dt); }
                    }
                    result.put("variable",hi>lo*1.05).put("sampled",n);
                }
                return result;
            } finally {
                video.release();
            }
        }
    }

    static String export(ContentResolver resolver, Uri input, Uri output, long startMs, long endMs)
            throws IOException {
        return export(resolver,input,output,startMs,endMs,-2);
    }

    static String export(ContentResolver resolver, Uri input, Uri output, long startMs, long endMs, int audioChoice)
            throws IOException {
        if (startMs < 0 || endMs <= startMs || endMs > Long.MAX_VALUE / 1000)
            throw new IOException("Укажите начало и конец в пределах видео");
        if (input == null || output == null || !"content".equals(input.getScheme())
                || !"content".equals(output.getScheme()) || input.equals(output))
            throw new IOException("Выберите видео и отдельный новый файл MP4");
        checkCancelled();
        try (AssetFileDescriptor source = resolver.openAssetFileDescriptor(input, "r")) {
            if (source == null) throw new IOException("Не удалось открыть исходное видео");
            MediaExtractor video = new MediaExtractor();
            MediaExtractor audio = new MediaExtractor();
            try {
                video.setDataSource(source);
                int picture = -1, sound = -1;
                boolean hasAudio = false;
                for (int i = 0; i < video.getTrackCount(); i++) {
                    String mime = video.getTrackFormat(i).getString(MediaFormat.KEY_MIME);
                    if (mime == null) continue;
                    if (picture < 0 && mime.startsWith("video/")) picture = i;
                    if (mime.startsWith("audio/")) {
                        hasAudio = true;
                        if (sound < 0 && (audioChoice == -2 || audioChoice == i) && audioFormat(mime))
                            sound = i;
                    }
                }
                if (picture < 0) throw new IOException("В файле нет доступной видеодорожки");
                MediaFormat vf = video.getTrackFormat(picture);
                long duration = vf.containsKey(MediaFormat.KEY_DURATION)
                        ? vf.getLong(MediaFormat.KEY_DURATION) : 0;
                if (duration > 0 && startMs * 1000 >= duration)
                    throw new IOException("Начало фрагмента за пределами видео");
                long end = duration > 0 ? Math.min(duration, endMs * 1000) : endMs * 1000;
                video.selectTrack(picture);
                long start = previousFrame(video,startMs);
                if (start >= end) throw new IOException("Ключевой кадр вне выбранного интервала");
                if (audioChoice >= 0 && sound < 0) throw new IOException("Выбранная звуковая дорожка недоступна");

                // Independent cursors keep the video seek anchored to a video keyframe.
                MediaFormat af = null;
                String audioStatus = audioChoice == -1 ? "Без звука" : hasAudio ? "Звук пропущен из-за формата" : "В исходнике нет звука";
                if (sound >= 0) {
                    audio.setDataSource(source);
                    audio.selectTrack(sound);
                    audio.seekTo(start, MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
                    while (audio.getSampleTime() >= 0 && audio.getSampleTime() < start) {
                        checkCancelled();
                        if (!audio.advance()) break;
                    }
                    if (audio.getSampleTime() >= start && audio.getSampleTime() < end) {
                        af = audio.getTrackFormat(sound);
                        audioStatus = "Звук сохранён";
                    } else audioStatus = "В этом фрагменте нет звука";
                }

                // Avoid opening with "w"/"rwt" before checking for aliases of the input.
                try (ParcelFileDescriptor dest = resolver.openFileDescriptor(output, "rw")) {
                    if (dest == null || dest.getStatSize() != 0)
                        throw new IOException("Выберите новый пустой файл в локальной папке");
                    FileDescriptor fd = dest.getFileDescriptor();
                    try {
                        remux(video, audio, vf, af, fd, start, end, duration);
                        long[] bounds = new long[2];
                        long written = verifyVideo(fd, af != null, bounds);
                        if (af != null) audioStatus += " · звук от начала " + bounds[0]/1000
                                + " мс" + (bounds[1]<0?"":", разница конца " + (bounds[1]-written)/1000 + " мс");
                        return "MP4 · " + time(start) + " – " + time(Math.addExact(start, written))
                                + " · " + audioStatus;
                    } catch (IOException | RuntimeException failure) {
                        String detail = failure instanceof IOException && failure.getMessage() != null
                                ? failure.getMessage() : "Не удалось записать MP4 с исходными кодеками";
                        try {
                            Os.ftruncate(fd, 0);
                        } catch (Exception cleanup) {
                            failure.addSuppressed(cleanup);
                            throw new IOException(detail + ". Удалите неполный выходной файл", failure);
                        }
                        throw new IOException(detail + ". Выходной файл оставлен пустым", failure);
                    }
                }
            } finally {
                audio.release();
                video.release();
            }
        } catch (SecurityException denied) {
            throw new IOException("Нет доступа к документу. Выберите файлы заново", denied);
        } catch (RuntimeException invalid) {
            throw new IOException("Не удалось прочитать видео. Проверьте формат и доступ к файлам", invalid);
        }
    }

    private static void remux(MediaExtractor video, MediaExtractor audio, MediaFormat vf, MediaFormat af,
                              FileDescriptor fd, long start, long end, long duration) throws IOException {
        MediaMuxer mux = new MediaMuxer(fd, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
        boolean started = false;
        try {
            if (vf.containsKey(MediaFormat.KEY_ROTATION))
                mux.setOrientationHint(vf.getInteger(MediaFormat.KEY_ROTATION));
            int v = mux.addTrack(vf);
            int a = af == null ? -1 : mux.addTrack(af);
            mux.start();
            started = true;
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            // getSampleSize is unavailable until Android 9. Never trust a file's allocation hint.
            ByteBuffer data = ByteBuffer.allocateDirect(Build.VERSION.SDK_INT < 28 ? 16 << 20 : 1 << 20);
            long vt = video.getSampleTime(), at = a < 0 ? -1 : audio.getSampleTime();
            boolean wroteVideo = false;
            while ((vt >= 0 && vt < end) || (at >= 0 && at < end)) {
                checkCancelled();
                boolean picture = vt >= 0 && vt < end && (at < 0 || vt <= at);
                MediaExtractor track = picture ? video : audio;
                long pts = picture ? vt : at;
                int flags = track.getSampleFlags();
                if ((flags & (MediaExtractor.SAMPLE_FLAG_ENCRYPTED | MediaExtractor.SAMPLE_FLAG_PARTIAL_FRAME)) != 0)
                    throw new IOException("Зашифрованные или неполные кадры не поддерживаются");
                if (pts < start) throw new IOException("Нарушена временная шкала видео");
                if (Build.VERSION.SDK_INT >= 28) {
                    long bytes = track.getSampleSize();
                    if (bytes > (32 << 20)) throw new IOException("Слишком большой кадр видео");
                    if (bytes > data.capacity()) data = ByteBuffer.allocateDirect(Integer.highestOneBit((int) bytes - 1) << 1);
                }
                data.clear();
                int size = track.readSampleData(data, 0);
                if (size <= 0 || size > data.capacity()) throw new IOException("Не удалось прочитать кадр");
                int sync = (flags & MediaExtractor.SAMPLE_FLAG_SYNC) != 0 ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0;
                info.set(0, size, pts - start, sync);
                mux.writeSampleData(picture ? v : a, data, info);
                long next = track.advance() ? track.getSampleTime() : -1;
                if (picture) {
                    wroteVideo = true;
                    vt = next;
                } else at = next;
            }
            if (!wroteVideo) throw new IOException("Нет кадров для сохранения");
            // Android MP4 muxer accepts an empty EOS to specify the final frame duration.
            if (duration > 0 || vt >= end) {
                info.set(0, 0, end - start, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                mux.writeSampleData(v, data, info);
            }
            started = false;
            mux.stop();
        } catch (IOException | RuntimeException error) {
            // release() implicitly stops a running muxer. Preserve the original sample error
            // when stop() also fails because a track has not received its first sample.
            if (started) {
                try { mux.stop(); }
                catch (RuntimeException secondary) { error.addSuppressed(secondary); }
            }
            throw error;
        } finally {
            mux.release();
        }
    }

    private static long verifyVideo(FileDescriptor fd, boolean expectAudio, long[] bounds) throws IOException {
        MediaExtractor check = new MediaExtractor();
        try {
            check.setDataSource(fd);
            if (expectAudio) {
                int audio = -1;
                for (int i = 0; i < check.getTrackCount(); i++) {
                    String mime = check.getTrackFormat(i).getString(MediaFormat.KEY_MIME);
                    if (mime != null && mime.startsWith("audio/")) { audio = i; break; }
                }
                if (audio < 0) throw new IOException("Не удалось сохранить звук в MP4");
                check.selectTrack(audio);
                if (check.getSampleTime() < 0) throw new IOException("Звуковая дорожка MP4 пуста");
                bounds[0]=check.getSampleTime();
                MediaFormat sound=check.getTrackFormat(audio);
                bounds[1]=sound.containsKey(MediaFormat.KEY_DURATION)
                        ? bounds[0]+sound.getLong(MediaFormat.KEY_DURATION) : -1;
                check.unselectTrack(audio);
            }
            for (int i = 0; i < check.getTrackCount(); i++) {
                MediaFormat f = check.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime == null || !mime.startsWith("video/") || !f.containsKey(MediaFormat.KEY_DURATION)) continue;
                check.selectTrack(i);
                check.seekTo(0,MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
                long length = f.getLong(MediaFormat.KEY_DURATION);
                if (length > 0 && check.getSampleTime() >= 0
                        && (check.getSampleFlags() & MediaExtractor.SAMPLE_FLAG_SYNC) != 0) return length;
            }
            throw new IOException("Не удалось подтвердить длительность и ключевой кадр MP4");
        } finally {
            check.release();
        }
    }

    private static void checkCancelled() throws IOException {
        if (Thread.currentThread().isInterrupted()) throw new IOException("Экспорт прерван");
    }

    private static String time(long us) {
        long ms = us / 1000;
        return String.format(Locale.ROOT, "%02d:%02d:%02d.%03d", ms / 3600000,
                ms / 60000 % 60, ms / 1000 % 60, ms % 1000);
    }
}
