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

import java.io.FileDescriptor;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.Locale;

/** Worker-thread MP4 remux of a user-selected video into a new, seekable SAF document. */
final class Clip {
    private Clip() {}

    static String export(ContentResolver resolver, Uri input, Uri output, long startMs, long endMs)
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
                        if (sound < 0 && (MediaFormat.MIMETYPE_AUDIO_AAC.equals(mime)
                                || MediaFormat.MIMETYPE_AUDIO_AMR_NB.equals(mime)
                                || MediaFormat.MIMETYPE_AUDIO_AMR_WB.equals(mime))) sound = i;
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
                video.seekTo(startMs * 1000, MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
                long start = video.getSampleTime();
                if (start < 0 || start >= end || (video.getSampleFlags() & MediaExtractor.SAMPLE_FLAG_SYNC) == 0)
                    throw new IOException("В этом интервале нет доступного начального ключевого кадра");

                // Independent cursors keep the video seek anchored to a video keyframe.
                MediaFormat af = null;
                String audioStatus = hasAudio ? "Звук пропущен из-за формата" : "В исходнике нет звука";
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
                        long written = verifyVideo(fd, af != null);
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

    private static long verifyVideo(FileDescriptor fd, boolean expectAudio) throws IOException {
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
                check.unselectTrack(audio);
            }
            for (int i = 0; i < check.getTrackCount(); i++) {
                MediaFormat f = check.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime == null || !mime.startsWith("video/") || !f.containsKey(MediaFormat.KEY_DURATION)) continue;
                check.selectTrack(i);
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
