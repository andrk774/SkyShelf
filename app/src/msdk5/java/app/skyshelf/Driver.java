package app.skyshelf;

import android.app.Application;
import android.location.Location;
import android.os.Handler;
import android.os.Looper;
import android.view.Surface;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

import dji.open.pilot.client.manager.ServerState;
import dji.sdk.keyvalue.key.BatteryKey;
import dji.sdk.keyvalue.key.CameraKey;
import dji.sdk.keyvalue.key.DJIKey;
import dji.sdk.keyvalue.key.FlightControllerKey;
import dji.sdk.keyvalue.key.GimbalKey;
import dji.sdk.keyvalue.key.ProductKey;
import dji.sdk.keyvalue.value.camera.CameraMode;
import dji.sdk.keyvalue.value.camera.CameraStorageInfo;
import dji.sdk.keyvalue.value.camera.CameraStorageInfos;
import dji.sdk.keyvalue.value.camera.SDCardLoadState;
import dji.sdk.keyvalue.value.common.EmptyMsg;
import dji.sdk.keyvalue.value.flightcontroller.FlightMode;
import dji.sdk.keyvalue.value.flightcontroller.GPSSignalLevel;
import dji.sdk.keyvalue.value.gimbal.GimbalAngleRotation;
import dji.sdk.keyvalue.value.gimbal.GimbalAngleRotationMode;
import dji.sdk.keyvalue.value.gimbal.GimbalResetType;
import dji.v5.common.callback.CommonCallbacks;
import dji.v5.common.error.IDJIError;
import dji.v5.common.register.DJISDKInitEvent;
import dji.v5.common.register.InitSettings;
import dji.v5.common.register.SDKLinKMode;
import dji.v5.manager.KeyManager;
import dji.v5.manager.SDKManager;
import dji.v5.manager.datacenter.MediaDataCenter;
import dji.v5.manager.interfaces.ICameraStreamManager;
import dji.v5.manager.interfaces.SDKManagerCallback;

import static dji.sdk.keyvalue.key.KeyTools.createKey;
import static dji.sdk.keyvalue.value.common.ComponentIndexType.LEFT_OR_MAIN;

final class Driver extends Link {
    private final Handler main = new Handler(Looper.getMainLooper());
    private Listener ui;
    private Registration registration;
    private Session session;
    private Surface target;
    private int width, height;

    @Override String family() { return "5"; }

    @Override void install(Application app) {
        com.cySdkyc.clx.Helper.install(app);
    }

    @Override void start(Application app, Listener listener) {
        ui = listener;
        ui.status("Инициализация DJI SDK 5…");
        registration = new Registration();
        registration.init(app);
    }

    @Override void retry() {
        if (registration != null) registration.retry();
    }

    @Override void onPause() {
        if (session != null && session.preparing) {
            session.finish(session.pending, "Отложенная съёмка отменена");
        }
    }

    @Override void surface(Surface surface, int w, int h) {
        target = surface;
        width = w;
        height = h;
        if (session != null) session.display();
    }

    @Override void command(String action) {
        if (session != null) session.send(action);
        else if (ui != null) ui.commandResult("Дрон не подключён");
    }

    private static String error(IDJIError e) {
        return e == null ? "Нет ответа DJI" : "Ошибка DJI · " + e.errorCode();
    }

    // The controller may be plugged in via USB while the aircraft is offline.
    private final class Registration implements SDKManagerCallback {
        private boolean initialized, registering, registered;
        private Object watch;

        void init(Application app) {
            SDKManager.getInstance().init(app, new InitSettings(SDKLinKMode.LOCAL), this);
        }

        void retry() {
            if (!initialized || registering || session != null) return;
            if (registered) {
                observeAircraft();
                return;
            }
            registering = true;
            ui.status("Регистрация DJI…");
            try {
                SDKManager.getInstance().registerApp();
            } catch (RuntimeException | LinkageError e) {
                registering = false;
                ui.status("Не удалось начать регистрацию DJI");
            }
        }

        @Override public void onInitProcess(DJISDKInitEvent event, int progress) {
            if (event == DJISDKInitEvent.INITIALIZE_COMPLETE) main.post(() -> {
                initialized = true;
                retry();
            });
        }
        @Override public void onRegisterSuccess() {
            main.post(() -> {
                registering = false;
                registered = true;
                observeAircraft();
            });
        }
        @Override public void onRegisterFailure(IDJIError e) {
            main.post(() -> {
                registering = false;
                registered = false;
                disconnect();
                ui.status("Регистрация не удалась · " + error(e));
            });
        }
        @Override public void onProductConnect(int id) { main.post(this::observeAircraft); }
        @Override public void onProductChanged(int id) { main.post(this::observeAircraft); }
        @Override public void onProductDisconnect(int id) { main.post(this::disconnect); }
        @SuppressWarnings("deprecation") // Required abstract method in SDKManagerCallback 5.21.
        @Override public void onDatabaseDownloadProgress(long done, long total) {}
        @Override public void onRemoteServerStateUpdated(ServerState state) {}
        @Override public void onRemoteServerCompatibleError(IDJIError e) {
            main.post(() -> ui.status(error(e)));
        }

        private void observeAircraft() {
            if (!registered) return;
            disconnect();
            Object token = watch = new Object();
            try {
                KeyManager.getInstance().listen(createKey(FlightControllerKey.KeyConnection),
                        token, true, (old, current) -> main.post(() -> connection(token, current)));
            } catch (RuntimeException | LinkageError e) {
                disconnect();
                ui.status("Не удалось связаться с контроллером DJI. Повторите подключение");
            }
        }

        private void connection(Object token, Boolean connected) {
            if (watch != token) return;
            if (!Boolean.TRUE.equals(connected)) {
                clearAircraft();
            } else if (session == null) {
                try {
                    session = new Session();
                    session.subscribe();
                } catch (RuntimeException | LinkageError e) {
                    clearAircraft();
                    ui.status("Не удалось получить телеметрию DJI. Повторите подключение");
                }
            }
        }

        private void disconnect() {
            Object previous = watch;
            watch = null;
            if (previous != null) cancel(previous);
            clearAircraft();
        }

        private void clearAircraft() {
            if (session != null) {
                Session previous = session;
                session = null;
                previous.close();
            }
            ui.sample("connected", false);
            if (registered) ui.status("Подключите пульт и включите дрон");
        }
    }

    private void cancel(Object owner) {
        try {
            KeyManager.getInstance().cancelListen(owner);
        } catch (RuntimeException | LinkageError e) {
            // The SDK may already be tearing down. Owner identity was invalidated first.
            ui.result("Служба телеметрии DJI недоступна при отключении");
        }
    }

    // All state is owned by the main thread. A reconnect creates a new session
    // so delayed telemetry and camera-mode confirmations cannot cross devices.
    private final class Session {
        private final KeyManager keys = KeyManager.getInstance();
        private ICameraStreamManager streams;
        private Surface attached;
        private boolean camera, gimbal, video, cameraRequest, preparing, gpsFix;
        private boolean compassError, homeSet, airborne, returnEstimateEnabled, batteryMissing;
        private Double latitude, longitude, homeLat, homeLon;
        private final float[] distance = new float[1];
        private Object pending;
        private final ICameraStreamManager.AvailableCameraUpdatedListener sources = list -> {
            boolean available = list != null && list.contains(LEFT_OR_MAIN);
            main.post(() -> {
                if (session != this) return;
                video = available;
                ui.sample("video", available);
                display();
            });
        };

        private <T> void watch(DJIKey<T> key, Consumer<T> update) {
            keys.listen(key, this, true, (old, current) -> main.post(() -> {
                if (session == this) update.accept(current);
            }));
        }

        private <T> void optional(DJIKey<T> key, Consumer<T> update) {
            try {
                watch(key, update);
            } catch (RuntimeException | LinkageError e) {
                // A missing optional sensor must not disable the camera or the flight link.
                update.accept(null);
            }
        }

        // Product firmware is a get-only key. Never listen for it or write to it.
        private void readFirmware() {
            try {
                keys.getValue(createKey(ProductKey.KeyFirmwareVersion),
                        new CommonCallbacks.CompletionCallbackWithParam<String>() {
                            @Override public void onSuccess(String value) {
                                main.post(() -> {
                                    if (session == Session.this && value != null && !value.trim().isEmpty()) {
                                        ui.sample("firmware", value.trim());
                                    }
                                });
                            }
                            @Override public void onFailure(IDJIError e) {
                                main.post(() -> {
                                    if (session == Session.this) ui.sample("firmware", null);
                                });
                            }
                        });
            } catch (RuntimeException | LinkageError e) {
                ui.sample("firmware", null);
            }
        }

        private void flightDetails() {
            optional(createKey(FlightControllerKey.KeyFlightMode),
                    v -> ui.sample("mode", v == null || v == FlightMode.UNKNOWN ? null : v.name().replace('_', ' ')));
            optional(createKey(FlightControllerKey.KeyAreMotorsOn), v -> ui.sample("motors", v));
            optional(createKey(FlightControllerKey.KeyIsFlying), v -> {
                airborne = Boolean.TRUE.equals(v);
                ui.sample("airborne", v);
                if (!airborne) ui.sample("remaining", null);
            });
            optional(createKey(FlightControllerKey.KeyCompassHasError), v -> {
                compassError = Boolean.TRUE.equals(v);
                if (compassError) ui.sample("heading", null);
            });
            optional(createKey(FlightControllerKey.KeyCompassHeading), v ->
                    ui.sample("heading", !compassError && v != null && Math.abs(v) <= 180
                            ? (v < 0 ? v + 360.0 : v) : null));
            optional(createKey(FlightControllerKey.KeyLowBatteryRTHEnabled), enabled -> {
                returnEstimateEnabled = Boolean.TRUE.equals(enabled);
                if (!returnEstimateEnabled) ui.sample("remaining", null);
            });
            optional(createKey(FlightControllerKey.KeyLowBatteryRTHInfo), info -> {
                Integer seconds = info == null ? null : info.getRemainingFlightTime();
                ui.sample("remaining", !batteryMissing && airborne && returnEstimateEnabled && seconds != null
                        && seconds > 0 && seconds < 65535 ? seconds : null);
            });
            optional(createKey(FlightControllerKey.KeyIsHomeLocationSet), set -> {
                homeSet = Boolean.TRUE.equals(set);
                if (!homeSet) homeLat = homeLon = null;
                homeDistance();
            });
            optional(createKey(FlightControllerKey.KeyHomeLocation), point -> {
                homeLat = point == null ? null : point.getLatitude();
                homeLon = point == null ? null : point.getLongitude();
                homeDistance();
            });
        }

        private void homeDistance() {
            ui.sample("homeKnown", homeSet && validPoint(homeLat, homeLon));
            if (!homeSet || !gpsFix || !validPoint(latitude, longitude) || !validPoint(homeLat, homeLon)) {
                ui.sample("homeDistance", null);
                return;
            }
            Location.distanceBetween(latitude, longitude, homeLat, homeLon, distance);
            ui.sample("homeDistance", (double) distance[0]);
        }

        private void batteryDetails() {
            optional(createKey(BatteryKey.KeyConnection), connected -> {
                // Some models omit the battery connection key. Only an explicit false invalidates data.
                batteryMissing = Boolean.FALSE.equals(connected);
                if (batteryMissing) {
                    for (String field : new String[]{"battery", "voltage", "temp", "cycles", "cells", "remaining"}) {
                        ui.sample(field, null);
                    }
                }
            });
            optional(createKey(BatteryKey.KeyChargeRemainingInPercent),
                    v -> ui.sample("battery", !batteryMissing && v != null && v >= 0 && v <= 100 ? v : null));
            optional(createKey(BatteryKey.KeyVoltage),
                    v -> ui.sample("voltage", batteryMissing || v == null || v <= 0 ? null : v / 1000.0));
            optional(createKey(BatteryKey.KeyBatteryTemperature), v -> ui.sample("temp", batteryMissing ? null : v));
            optional(createKey(BatteryKey.KeyNumberOfDischarges),
                    v -> ui.sample("cycles", !batteryMissing && v != null && v >= 0 && v < 65535 ? v : null));
            optional(createKey(BatteryKey.KeyCellVoltages), v -> ui.sample("cells", batteryMissing ? null : cellVolts(v)));
        }

        void subscribe() {
            ui.sample("connected", true);
            ui.status("Дрон подключён · DJI SDK 5");
            watch(createKey(ProductKey.KeyProductType),
                    v -> ui.sample("model", v == null ? null : v.name().replace('_', ' ')));
            readFirmware();
            flightDetails();
            batteryDetails();
            watch(createKey(FlightControllerKey.KeyGPSSatelliteCount),
                    v -> ui.sample("satellites", v != null && v >= 0 && v < 255 ? v : null));
            watch(createKey(FlightControllerKey.KeyGPSSignalLevel), level -> {
                gpsFix = level != null && level != GPSSignalLevel.LEVEL_NONE
                        && level != GPSSignalLevel.UNKNOWN && level != GPSSignalLevel.LEVEL_0;
                if (!gpsFix) {
                    latitude = longitude = null;
                    ui.sample("lat", null);
                    ui.sample("lon", null);
                    ui.sample("homeDistance", null);
                }
            });
            watch(createKey(FlightControllerKey.KeyAircraftLocation3D), v -> {
                Double lat = v == null ? null : v.getLatitude();
                Double lon = v == null ? null : v.getLongitude();
                ui.sample("gpsPending", !gpsFix && validPoint(lat, lon));
                boolean valid = gpsFix && validPoint(lat, lon);
                latitude = valid ? lat : null;
                longitude = valid ? lon : null;
                ui.sample("lat", latitude);
                ui.sample("lon", longitude);
                homeDistance();
                ui.sample("altitude", v == null ? null : v.getAltitude());
            });
            watch(createKey(FlightControllerKey.KeyAircraftVelocity), v -> ui.sample("speed",
                    v == null || v.getX() == null || v.getY() == null ? null : Math.hypot(v.getX(), v.getY())));
            DJIKey<Boolean> recording = createKey(CameraKey.KeyIsRecording, LEFT_OR_MAIN);
            watch(createKey(CameraKey.KeyConnection, LEFT_OR_MAIN), v -> {
                camera = Boolean.TRUE.equals(v);
                ui.sample("camera", camera);
                // The asynchronous first value of KeyIsRecording can arrive before KeyConnection.
                ui.sample("recording", camera ? cached(recording) : null);
                if (!camera && pending != null && cameraRequest) finish(pending, "Камера отключена");
            });
            watch(recording, v -> ui.sample("recording", camera ? v : null));
            watch(createKey(GimbalKey.KeyConnection, LEFT_OR_MAIN), v -> {
                gimbal = Boolean.TRUE.equals(v);
                ui.sample("gimbal", gimbal);
                if (!gimbal) {
                    ui.sample("pitch", null);
                    if (pending != null && !cameraRequest) finish(pending, "Подвес отключён");
                }
            });
            watch(createKey(GimbalKey.KeyGimbalAttitude, LEFT_OR_MAIN),
                    v -> ui.sample("pitch", !gimbal || v == null ? null : v.getPitch()));
            try {
                streams = MediaDataCenter.getInstance().getCameraStreamManager();
                if (streams != null) streams.addAvailableCameraUpdatedListener(sources);
            } catch (RuntimeException | LinkageError e) {
                ui.sample("video", false);
                ui.result("Предпросмотр DJI недоступен");
            }
        }

        private <T> T cached(DJIKey<T> key) {
            try {
                return keys.getValue(key);
            } catch (RuntimeException | LinkageError e) {
                return null;
            }
        }

        void display() {
            if (streams == null) return;
            try {
                if (attached != null) streams.removeCameraStreamSurface(attached);
                attached = null;
                if (video && target != null && target.isValid() && width > 0 && height > 0) {
                    streams.putCameraStreamSurface(LEFT_OR_MAIN, target, width, height,
                            ICameraStreamManager.ScaleType.CENTER_INSIDE);
                    attached = target;
                }
            } catch (RuntimeException | LinkageError e) {
                ui.sample("video", false);
                ui.result("Не удалось подключить видеопоток DJI");
            }
        }

        void close() {
            cancel(this);
            video = false;
            display();
            try {
                if (streams != null) streams.removeAvailableCameraUpdatedListener(sources);
            } catch (RuntimeException | LinkageError e) {
                ui.result("Видеопоток DJI недоступен при отключении");
            }
            if (pending != null) ui.commandResult("Связь потеряна, результат команды неизвестен");
            pending = null;
        }

        void send(String action) {
            if (pending != null) {
                ui.commandResult("Дождитесь ответа на предыдущую команду");
                return;
            }
            Object request = pending = new Object();
            cameraRequest = action.equals("photo") || action.equals("record") || action.equals("stop");
            main.postDelayed(() -> finish(request, "Нет ответа DJI, проверьте состояние устройства"), 10000);
            try {
                switch (action) {
                    case "center":
                        if (!gimbal) break;
                        keys.performAction(createKey(GimbalKey.KeyGimbalReset, LEFT_OR_MAIN),
                                GimbalResetType.RECENTER, completion(request, "Подвес по центру"));
                        return;
                    case "down":
                        if (!gimbal) break;
                        GimbalAngleRotation rotation = new GimbalAngleRotation();
                        rotation.setMode(GimbalAngleRotationMode.ABSOLUTE_ANGLE);
                        rotation.setPitch(-90.0);
                        rotation.setPitchIgnored(false);
                        rotation.setYawIgnored(true);
                        rotation.setRollIgnored(true);
                        rotation.setDuration(1.5);
                        keys.performAction(createKey(GimbalKey.KeyRotateByAngle, LEFT_OR_MAIN),
                                rotation, completion(request, "Подвес направлен вниз"));
                        return;
                    case "stop":
                        if (!camera) break;
                        keys.performAction(createKey(CameraKey.KeyStopRecord, LEFT_OR_MAIN),
                                completion(request, "Запись остановлена"));
                        return;
                    case "photo":
                    case "record":
                        if (!camera) break;
                        prepareCamera(request, action.equals("photo"));
                        return;
                    default: break;
                }
                finish(request, "Команда недоступна для этого устройства");
            } catch (RuntimeException | LinkageError e) {
                finish(request, "Не удалось отправить команду DJI");
            }
        }

        private void prepareCamera(Object request, boolean photo) {
            if (Boolean.TRUE.equals(keys.getValue(createKey(CameraKey.KeyIsRecording, LEFT_OR_MAIN)))) {
                finish(request, "Сначала остановите видеозапись");
                return;
            }
            DJIKey<CameraMode> key = createKey(CameraKey.KeyCameraMode, LEFT_OR_MAIN);
            CameraMode mode = photo ? CameraMode.PHOTO_NORMAL : CameraMode.VIDEO_NORMAL;
            List<CameraMode> modes = keys.getValue(createKey(CameraKey.KeyCameraModeRange, LEFT_OR_MAIN));
            if (modes != null && !modes.isEmpty() && !modes.contains(mode)) {
                finish(request, "Камера не поддерживает этот режим съёмки");
                return;
            }
            CameraStorageInfos storage = keys.getValue(createKey(CameraKey.KeyCameraStorageInfos, LEFT_OR_MAIN));
            CameraStorageInfo media = storage == null ? null : storage.getCurrentCameraStorageInfo();
            if (media != null && (media.getStorageState() == SDCardLoadState.NOT_INSERTED
                    || Integer.valueOf(0).equals(media.getStorageLeftCapacity()))) {
                finish(request, "Проверьте накопитель и свободное место в камере");
                return;
            }
            if (keys.getValue(key) == mode) {
                capture(request, photo);
                return;
            }
            preparing = true;
            keys.setValue(key, mode, new CommonCallbacks.CompletionCallback() {
                @Override public void onSuccess() { main.post(() -> capture(request, photo)); }
                @Override public void onFailure(IDJIError e) { main.post(() -> finish(request, error(e))); }
            });
        }

        private void capture(Object request, boolean photo) {
            if (session != this || pending != request) return;
            preparing = false;
            if (!camera) {
                finish(request, "Камера отключена");
                return;
            }
            try {
                if (Boolean.TRUE.equals(keys.getValue(createKey(CameraKey.KeyIsRecording, LEFT_OR_MAIN)))) {
                    finish(request, "Запись уже идёт");
                    return;
                }
                keys.performAction(createKey(photo ? CameraKey.KeyStartShootPhoto : CameraKey.KeyStartRecord,
                        LEFT_OR_MAIN), completion(request, photo ? "Снимок сделан" : "Запись начата"));
            } catch (RuntimeException | LinkageError e) {
                finish(request, "Съёмка недоступна");
            }
        }

        private CommonCallbacks.CompletionCallbackWithParam<EmptyMsg> completion(Object request, String ok) {
            return new CommonCallbacks.CompletionCallbackWithParam<EmptyMsg>() {
                @Override public void onSuccess(EmptyMsg value) { main.post(() -> finish(request, ok)); }
                @Override public void onFailure(IDJIError e) { main.post(() -> finish(request, error(e))); }
            };
        }

        private void finish(Object request, String message) {
            if (session != this || pending != request) return;
            preparing = false;
            pending = null;
            ui.commandResult(message);
        }
    }

    private static boolean validPoint(Double lat, Double lon) {
        return lat != null && lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
                && (lat != 0.0 || lon != 0.0);
    }

    private static List<Double> cellVolts(List<Integer> millivolts) {
        if (millivolts == null || millivolts.isEmpty()) return null;
        List<Double> volts = new ArrayList<>(millivolts.size());
        for (Integer mv : millivolts) {
            // Do not renumber cells by skipping a missing measurement.
            if (mv == null || mv <= 0 || mv > 5000) return null;
            volts.add(mv / 1000.0);
        }
        return volts;
    }
}
