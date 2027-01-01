package app.skyshelf;

import android.app.Activity;
import android.app.Application;
import android.content.Intent;
import android.hardware.usb.UsbAccessory;
import android.hardware.usb.UsbManager;
import android.location.Location;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Surface;
import android.view.SurfaceHolder;

import java.util.ArrayList;
import java.util.List;

import dji.common.camera.SettingsDefinitions.CameraMode;
import dji.common.camera.SettingsDefinitions.FlatCameraMode;
import dji.common.camera.SettingsDefinitions.ShootPhotoMode;
import dji.common.error.DJIError;
import dji.common.error.DJISDKError;
import dji.common.flightcontroller.FlightControllerState;
import dji.common.flightcontroller.FlightMode;
import dji.common.flightcontroller.GPSSignalLevel;
import dji.common.flightcontroller.GoHomeAssessment;
import dji.common.flightcontroller.LocationCoordinate3D;
import dji.common.gimbal.Attitude;
import dji.common.gimbal.CapabilityKey;
import dji.common.gimbal.Rotation;
import dji.common.gimbal.RotationMode;
import dji.common.model.LocationCoordinate2D;
import dji.common.util.CommonCallbacks.CompletionCallback;
import dji.common.util.CommonCallbacks.CompletionCallbackWith;
import dji.common.util.DJIParamCapability;
import dji.common.util.DJIParamMinMaxCapability;
import dji.sdk.base.BaseComponent;
import dji.sdk.base.BaseProduct;
import dji.sdk.battery.Battery;
import dji.sdk.camera.Camera;
import dji.sdk.camera.VideoFeeder;
import dji.sdk.codec.DJICodecManager;
import dji.sdk.flightcontroller.FlightController;
import dji.sdk.gimbal.Gimbal;
import dji.sdk.products.Aircraft;
import dji.sdk.sdkmanager.DJISDKInitEvent;
import dji.sdk.sdkmanager.DJISDKManager;

/** MSDK 4.18. Load the SDK callback implementation only after Application attachment. */
final class Driver extends Link {
    private Session session;
    private Surface output;
    private SurfaceHolder holder;
    private int width, height;

    @Override String family() { return "4"; }

    @Override void install(Application app) {
        com.cySdkyc.clx.Helper.install(app);
    }

    @Override void start(Application app, Listener listener) {
        session = new Session(app, listener);
        session.preview.attach(holder, output, width, height);
        session.register();
    }

    @Override void retry() {
        if (session != null) session.retry();
    }

    @Override void onPause() {
        if (session != null && session.preparing) session.cancelCommand();
    }

    @Override void holder(SurfaceHolder holder, int w, int h) {
        this.holder = holder;
        super.holder(holder, w, h);
    }

    @Override void surface(Surface surface, int w, int h) {
        if (surface == null || (holder != null && holder.getSurface() != surface)) holder = null;
        output = surface;
        width = w;
        height = h;
        if (session != null) session.preview.attach(holder, surface, w, h);
    }

    @Override void command(String action) {
        if (session != null) session.command(action);
    }

    /** Never forward arbitrary intent extras or broadcast outside this package. */
    public static final class Usb extends Activity {
        @Override protected void onCreate(Bundle savedInstanceState) {
            super.onCreate(savedInstanceState);
            if (UsbManager.ACTION_USB_ACCESSORY_ATTACHED.equals(getIntent().getAction())) {
                UsbManager manager = (UsbManager) getSystemService(USB_SERVICE);
                UsbAccessory[] devices = manager == null ? null : manager.getAccessoryList();
                if (devices != null && devices.length > 0 && manager.hasPermission(devices[0])) {
                    if (((App) getApplication()).available()) {
                        try {
                            sendBroadcast(new Intent(DJISDKManager.USB_ACCESSORY_ATTACHED).setPackage(getPackageName()));
                        } catch (RuntimeException | LinkageError ignored) {
                            // Keep the launcher accessible if the SDK failed to load.
                        }
                    }
                    Intent home = getPackageManager().getLaunchIntentForPackage(getPackageName());
                    if (home != null) startActivity(home.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP));
                }
            }
            finish();
        }
    }

    /** All state changes except decoder input are serialized on the main looper. */
    private static final class Session implements DJISDKManager.SDKManagerCallback {
        final Handler main = new Handler(Looper.getMainLooper());
        final Application app;
        final Listener ui;
        final Preview preview;
        BaseProduct product;
        FlightController flight;
        Battery battery;
        long nextCellRead;
        int cellRequest;
        final float[] distance = new float[1];
        Gimbal gimbal;
        Camera camera;
        boolean registering, sdkReady, registered;
        boolean recording;
        int actionId;
        boolean busy, preparing;

        Session(Application app, Listener ui) {
            this.app = app;
            this.ui = ui;
            this.preview = new Preview(app, ui, main);
        }

        void register() {
            if (registering) return;
            registering = true;
            ui.status("Регистрация DJI SDK 4.18…");
            new Thread(() -> {
                try {
                    DJISDKManager.getInstance().registerApp(app, this);
                } catch (RuntimeException | LinkageError failure) {
                    main.post(() -> {
                        registering = false;
                        ui.status("Ошибка запуска DJI 4 • " + failure.getClass().getSimpleName());
                    });
                }
            }, "dji4-register").start();
        }

        @Override public void onRegister(DJIError error) {
            main.post(() -> {
                registering = false;
                if (error != DJISDKError.REGISTRATION_SUCCESS) {
                    ui.status("Ошибка регистрации DJI 4 • " + describe(error));
                    return;
                }
                sdkReady = true;
                retry();
            });
        }

        void retry() {
            if (registering) return;
            if (!sdkReady) {
                register();
                return;
            }
            try {
                if (registered) {
                    refresh();
                    return;
                }
                ui.status("DJI 4 • Ожидание устройства");
                registered = DJISDKManager.getInstance().startConnectionToProduct();
                if (registered) refresh();
                else ui.status("DJI 4 • Не удалось начать подключение");
            } catch (RuntimeException | LinkageError e) {
                ui.status("Ошибка подключения DJI 4 • " + e.getClass().getSimpleName());
            }
        }

        @Override public void onInitProcess(DJISDKInitEvent event, int progress) {}
        @Override public void onDatabaseDownloadProgress(long current, long total) {}
        @Override public void onProductDisconnect() { main.post(() -> bind(null)); }
        @Override public void onProductConnect(BaseProduct next) { main.post(() -> bind(next)); }
        @Override public void onProductChanged(BaseProduct next) { main.post(() -> bind(next)); }

        @Override public void onComponentChange(BaseProduct.ComponentKey key, BaseComponent before, BaseComponent after) {
            if (before != null) before.setComponentListener(null);
            if (after != null) after.setComponentListener(connected -> main.post(this::refresh));
            main.post(this::refresh);
        }

        void refresh() {
            bind(DJISDKManager.getInstance().getProduct());
        }

        static <T extends BaseComponent> T connected(T component) {
            return component != null && component.isConnected() ? component : null;
        }

        void bind(BaseProduct next) {
            if (!registered) return;
            boolean live = next != null && next.isConnected();
            if (product != next) {
                product = next;
                cancelCommand();
            }
            ui.sample("connected", live);
            ui.sample("model", live && next.getModel() != null ? next.getModel().getDisplayName() : null);
            String firmware = live ? next.getFirmwarePackageVersion() : null;
            ui.sample("firmware", firmware == null || firmware.trim().isEmpty() ? null : firmware.trim());
            ui.status(live ? "DJI 4 • Устройство подключено" : "DJI 4 • Ожидание устройства");
            bindFlight(live && next instanceof Aircraft ? connected(((Aircraft) next).getFlightController()) : null);
            bindBattery(live ? connected(next.getBattery()) : null);
            bindGimbal(live ? connected(next.getGimbal()) : null);
            Camera primary = live ? next.getCamera() : null;
            if (live && primary == null) primary = next.getCameraWithComponentIndex(0);
            bindCamera(connected(primary));
        }

        void bindFlight(FlightController next) {
            if (flight == next) return;
            if (flight != null) flight.setStateCallback(null);
            flight = next;
            clear("altitude", "speed", "satellites", "lat", "lon", "heading", "mode",
                    "homeDistance", "motors", "airborne", "remaining", "gpsPending", "homeKnown");
            if (next != null) next.setStateCallback(state -> main.post(() -> {
                if (flight == next) flightSample(state);
            }));
        }

        void flightSample(FlightControllerState state) {
            LocationCoordinate3D point = state.getAircraftLocation();
            GPSSignalLevel gps = state.getGPSSignalLevel();
            boolean valid = point != null && gps != null && gps != GPSSignalLevel.NONE &&
                    gps != GPSSignalLevel.LEVEL_0 && LocationCoordinate2D.isValid(point.getLatitude(), point.getLongitude());
            LocationCoordinate2D home = state.getHomeLocation();
            boolean homeKnown = state.isHomeLocationSet() && home != null && home.isValid();
            ui.sample("gpsPending", point != null && !valid &&
                    LocationCoordinate2D.isValid(point.getLatitude(), point.getLongitude()));
            ui.sample("homeKnown", homeKnown);
            if (valid && homeKnown) {
                Location.distanceBetween(point.getLatitude(), point.getLongitude(),
                        home.getLatitude(), home.getLongitude(), distance);
                ui.sample("homeDistance", finite(distance[0]));
            } else ui.sample("homeDistance", null);
            ui.sample("lat", valid ? point.getLatitude() : null);
            ui.sample("lon", valid ? point.getLongitude() : null);
            ui.sample("altitude", point == null ? null : finite(point.getAltitude()));
            ui.sample("speed", finite(Math.hypot(state.getVelocityX(), state.getVelocityY())));
            int count = state.getSatelliteCount();
            ui.sample("satellites", count >= 0 && count < 255 ? count : null);
            FlightMode mode = state.getFlightMode();
            ui.sample("mode", mode == null || mode == FlightMode.UNKNOWN ? null : mode.name());
            double yaw = state.getAttitude() == null ? Double.NaN : state.getAttitude().yaw;
            ui.sample("heading", Math.abs(yaw) <= 360 ? (yaw + 360) % 360 : null);
            ui.sample("airborne", state.isFlying());
            ui.sample("motors", state.areMotorsOn());
            GoHomeAssessment assessment = state.getGoHomeAssessment();
            int seconds = assessment == null ? 0 : assessment.getRemainingFlightTime();
            ui.sample("remaining", state.isFlying() && seconds > 0 && seconds < 65535 ? seconds : null);
        }

        void bindBattery(Battery next) {
            if (battery == next) return;
            if (battery != null) battery.setStateCallback(null);
            battery = next;
            cellRequest++;
            nextCellRead = 0;
            clear("battery", "voltage", "temp", "cycles", "cells");
            if (next != null) next.setStateCallback(state -> main.post(() -> {
                if (battery != next) return;
                int percent = state.getChargeRemainingInPercent();
                ui.sample("battery", percent >= 0 && percent <= 100 ? percent : null);
                ui.sample("voltage", state.getVoltage() > 0 ? state.getVoltage() / 1000.0 : null);
                ui.sample("temp", finite(state.getTemperature()));
                int discharges = state.getNumberOfDischarges();
                boolean smart = next.isSmartBattery();
                ui.sample("cycles", smart && discharges >= 0 && discharges < 65535 ? discharges : null);
                if (smart && SystemClock.elapsedRealtime() >= nextCellRead) readCells(next);
            }));
        }

        // Poll the optional async property at most once per 10 s without replacing the battery listener.
        void readCells(Battery source) {
            nextCellRead = SystemClock.elapsedRealtime() + 10000;
            int request = ++cellRequest;
            main.postDelayed(() -> {
                if (request == cellRequest) {
                    cellRequest++;
                    clear("cells");
                }
            }, 5000);
            try {
                int count = source.getNumberOfCells();
                source.getCellVoltages(new CompletionCallbackWith<Integer[]>() {
                    @Override public void onSuccess(Integer[] mv) {
                        List<Double> values = cellVolts(mv, count);
                        main.post(() -> completeCells(request, values));
                    }
                    @Override public void onFailure(DJIError error) {
                        main.post(() -> completeCells(request, null));
                    }
                });
            } catch (RuntimeException unsupported) {
                completeCells(request, null);
            }
        }

        void completeCells(int request, List<Double> values) {
            if (request != cellRequest) return;
            cellRequest++;
            ui.sample("cells", values);
        }

        static List<Double> cellVolts(Integer[] mv, int count) {
            if (mv == null || mv.length == 0 || (count > 0 && count != mv.length)) return null;
            List<Double> values = new ArrayList<>(mv.length);
            for (Integer value : mv) {
                if (value == null || value <= 0 || value > 5000) return null;
                values.add(value / 1000.0);
            }
            return values;
        }

        void bindGimbal(Gimbal next) {
            ui.sample("gimbal", next != null);
            if (gimbal == next) return;
            if (gimbal != null) gimbal.setStateCallback(null);
            gimbal = next;
            clear("pitch");
            if (next != null) next.setStateCallback(state -> main.post(() -> {
                if (gimbal != next) return;
                Attitude attitude = state.getAttitudeInDegrees();
                ui.sample("pitch", attitude == null || attitude.getPitch() == Attitude.NO_ROTATION
                        ? null : finite(attitude.getPitch()));
            }));
        }

        void bindCamera(Camera next) {
            ui.sample("camera", next != null);
            if (camera == next) return;
            if (camera != null) {
                camera.setSystemStateCallback(null);
                cancelCommand();
            }
            camera = next;
            recording = false;
            clear("recording");
            preview.cameraChanged(next != null);
            if (next != null) next.setSystemStateCallback(state -> main.post(() -> {
                if (camera != next) return;
                recording = state.isRecording();
                ui.sample("recording", recording);
            }));
        }

        static Double finite(double number) {
            return Double.isNaN(number) || Double.isInfinite(number) ? null : number;
        }

        void clear(String... names) {
            for (String name : names) ui.sample(name, null);
        }

        static String describe(DJIError error) {
            return error == null ? "Нет ответа SDK" : error.getDescription();
        }

        void cancelCommand() {
            if (busy) ui.commandResult("Устройство изменилось, проверьте состояние камеры");
            actionId++;
            busy = false;
            preparing = false;
        }

        void command(String action) {
            if (busy) {
                ui.commandResult("Дождитесь ответа устройства");
                return;
            }
            if (product == null || !product.isConnected()) {
                ui.commandResult("Устройство отключено");
                return;
            }
            final int id = ++actionId;
            busy = true;
            main.postDelayed(() -> {
                if (id == actionId && busy) {
                    busy = false;
                    preparing = false;
                    ui.commandResult("Нет подтверждения DJI. Проверьте состояние устройства");
                }
            }, 12000);
            CompletionCallback<DJIError> done = error -> main.post(() -> finish(id, error));
            try {
                switch (action) {
                    case "center":
                    case "down":
                        if (connected(gimbal) == null) finish(id, DJISDKError.DEVICE_NOT_FOUND);
                        else tilt(gimbal, "center".equals(action) ? 0f : -90f, done);
                        break;
                    case "photo":
                    case "record":
                    case "stop":
                        if (connected(camera) == null) finish(id, DJISDKError.DEVICE_NOT_FOUND);
                        else if ("stop".equals(action)) camera.stopRecordVideo(done);
                        else if (recording) finish(id, DJISDKError.SYSTEM_BUSY);
                        else capture(id, camera, "photo".equals(action), done);
                        break;
                    default:
                        finish(id, DJISDKError.FEATURE_NOT_SUPPORTED);
                }
            } catch (RuntimeException | LinkageError ex) {
                finish(id, DJISDKError.COMMAND_EXECUTION_FAILED);
            }
        }

        void finish(int id, DJIError error) {
            if (id != actionId || !busy) return;
            busy = false;
            preparing = false;
            ui.commandResult(error == null ? "DJI подтвердил команду" : "DJI • " + describe(error));
        }

        // An absolute angle avoids the model-specific reset() toggle on Phantom.
        void tilt(Gimbal target, float pitch, CompletionCallback<DJIError> done) {
            DJIParamCapability capability = target.getCapabilities().get(CapabilityKey.ADJUST_PITCH);
            if (capability != null && !capability.isSupported()) {
                done.onResult(DJISDKError.FEATURE_NOT_SUPPORTED);
                return;
            }
            if (capability instanceof DJIParamMinMaxCapability) {
                DJIParamMinMaxCapability range = (DJIParamMinMaxCapability) capability;
                if (range.getMin() != null) pitch = Math.max(pitch, range.getMin().floatValue());
                if (range.getMax() != null) pitch = Math.min(pitch, range.getMax().floatValue());
            }
            target.rotate(new Rotation.Builder().mode(RotationMode.ABSOLUTE_ANGLE)
                    .pitch(pitch).time(1.5).build(), done);
        }

        void capture(int id, Camera target, boolean photo, CompletionCallback<DJIError> done) {
            preparing = true;
            CompletionCallback<DJIError> ready = step(id, target, () -> {
                preparing = false;
                if (photo) target.startShootPhoto(done);
                else target.startRecordVideo(done);
            });
            if (target.isFlatCameraModeSupported()) {
                target.setFlatMode(photo ? FlatCameraMode.PHOTO_SINGLE : FlatCameraMode.VIDEO_NORMAL, ready);
            } else if (photo) {
                target.setMode(CameraMode.SHOOT_PHOTO, step(id, target,
                        () -> target.setShootPhotoMode(ShootPhotoMode.SINGLE, ready)));
            } else {
                target.setMode(CameraMode.RECORD_VIDEO, ready);
            }
        }

        // Do not run a queued shutter command on a newly connected camera or after timeout.
        CompletionCallback<DJIError> step(int id, Camera target, Runnable next) {
            return error -> main.post(() -> {
                if (!preparing || id != actionId) return;
                try {
                    if (error != null) finish(id, error);
                    else if (camera != target || !target.isConnected() || product == null || !product.isConnected()) {
                        finish(id, DJISDKError.DEVICE_NOT_FOUND);
                    } else if (recording) finish(id, DJISDKError.SYSTEM_BUSY);
                    else next.run();
                } catch (RuntimeException | LinkageError ex) {
                    finish(id, DJISDKError.COMMAND_EXECUTION_FAILED);
                }
            });
        }
    }

    /** Only the borrowed preview surface is detached. The Activity owns its lifetime. */
    private static final class Preview {
        final Application app;
        final Listener ui;
        final Handler main;
        SurfaceHolder holder;
        Surface surface;
        int width, height;
        boolean camera;
        VideoFeeder.VideoFeed feed;
        VideoFeeder.VideoDataListener reader;
        DJICodecManager codec;

        Preview(Application app, Listener ui, Handler main) {
            this.app = app;
            this.ui = ui;
            this.main = main;
        }

        void attach(SurfaceHolder holder, Surface surface, int width, int height) {
            if (this.surface == surface && this.width == width && this.height == height && codec != null) return;
            this.holder = holder;
            this.surface = surface;
            this.width = width;
            this.height = height;
            restart();
        }

        void cameraChanged(boolean available) {
            camera = available;
            restart();
        }

        void restart() {
            close();
            if (!camera || surface == null || !surface.isValid() || width < 1 || height < 1) return;
            try {
                VideoFeeder source = VideoFeeder.getInstance();
                feed = source.isFetchKeyFrameNeeded() || source.isLensDistortionCalibrationNeeded()
                        ? source.provideTranscodedVideoFeed() : source.getPrimaryVideoFeed();
                if (feed == null) {
                    ui.result("Основной видеопоток недоступен");
                    return;
                }
                DJICodecManager active = holder != null
                        ? new DJICodecManager(app, holder, width, height)
                        : new DJICodecManager(app, surface, width, height, DJICodecManager.VideoSource.CAMERA);
                synchronized (this) { codec = active; }
                reader = (data, size) -> {
                    synchronized (this) {
                        if (active != codec || data == null || size < 1 || size > data.length) return;
                        try {
                            active.sendDataToDecoder(data, size);
                        } catch (RuntimeException | LinkageError failure) {
                            main.post(() -> decoderError(active));
                        }
                    }
                };
                if (!feed.addVideoDataListener(reader)) {
                    close();
                    ui.result("Не удалось подключить видеопоток");
                } else {
                    main.post(watch);
                }
            } catch (RuntimeException | LinkageError failure) {
                close();
                ui.result("Ошибка видео DJI • " + failure.getClass().getSimpleName());
            }
        }

        void decoderError(DJICodecManager failed) {
            if (codec == failed) {
                close();
                ui.result("Декодер DJI недоступен");
            }
        }

        final Runnable watch = new Runnable() {
            @Override public void run() {
                if (codec == null) return;
                try {
                    ui.sample("video", codec.hasVideoData());
                    main.postDelayed(this, 1000);
                } catch (RuntimeException | LinkageError failure) {
                    decoderError(codec);
                }
            }
        };

        void close() {
            main.removeCallbacks(watch);
            DJICodecManager old;
            synchronized (this) {
                old = codec;
                codec = null;
            }
            try {
                try {
                    if (feed != null && reader != null) feed.removeVideoDataListener(reader);
                } finally {
                    feed = null;
                    reader = null;
                    if (old != null) {
                        try { old.cleanSurface(); }
                        finally { old.destroyCodec(); }
                    }
                }
            } catch (RuntimeException | LinkageError failure) {
                ui.result("Ошибка остановки видео DJI");
            }
            ui.sample("video", false);
        }
    }
}
