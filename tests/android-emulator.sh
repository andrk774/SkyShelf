#!/usr/bin/env bash
# Smoke test on a new GitHub-hosted runner. Never use a connected phone.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
case "$1" in Hub|Offline) flavor=${1,,} ;; *) exit 2 ;; esac
apk="${2:-app/build/outputs/apk/$flavor/debug/app-$flavor-debug.apk}"
test -s "$apk"
if [[ ! -w /dev/kvm ]]; then
    sudo setfacl -m "u:$(id -un):rw" /dev/kvm
fi
case "${DJI_FLAVOR:-}" in
    '') api=35; tag=google_apis; pages=4096; gpu=off; enabled=no; ram=3584; features=(-feature -Vulkan) ;;
    Msdk4|Msdk5) api=36; tag=google_apis_ps16k; pages=16384; gpu=lavapipe; enabled=yes; ram=6144; features=() ;;
    *) exit 2 ;;
esac
abi=x86_64
if [[ "${SKY_ANDROID8:-}" == 1 ]]; then
    [[ "$flavor" == offline && -z "${DJI_FLAVOR:-}" && -z "${SKY_PREVIOUS_APK:-}" ]]
    api=26
    ram=2048
    abi=x86
fi
if [[ "${SKY_STUB_16K:-}" == 1 ]]; then
    [[ "$flavor" == offline && "$api" == 35 && -z "${DJI_FLAVOR:-}" && -z "${SKY_PREVIOUS_APK:-}" ]]
    tag=google_apis_ps16k; pages=16384; ram=6144
fi
image="system-images;android-$api;$tag;$abi"
sysdir="system-images/android-$api/$tag/$abi"
sdkmanager "emulator" "platform-tools" "$image" > "$RUNNER_TEMP/sdk-install.log"
# This API 35 system image may not ship the device catalogue used by avdmanager.
# Define one isolated phone profile without changing default Android SDK settings.
export ANDROID_AVD_HOME="$RUNNER_TEMP/sky-avds"
avd="$ANDROID_AVD_HOME/sky-ci.avd"
mkdir -p "$avd"
test -f "$ANDROID_HOME/$sysdir/system.img"
cat > "$ANDROID_AVD_HOME/sky-ci.ini" <<AVD
avd.ini.encoding=UTF-8
path=$avd
target=android-$api
AVD
cat > "$avd/config.ini" <<AVD
AvdId=sky-ci
avd.ini.displayname=SkyShelf CI
abi.type=$abi
hw.cpu.arch=$abi
hw.cpu.ncore=2
hw.ramSize=$ram
hw.lcd.width=720
hw.lcd.height=1560
hw.lcd.density=280
hw.keyboard=yes
hw.gpu.enabled=$enabled
hw.gpu.mode=$gpu
hw.camera.front=none
hw.camera.back=none
disk.dataPartition.size=2G
image.sysdir.1=$sysdir/
tag.id=$tag
tag.display=Google APIs
PlayStore.enabled=false
AVD
"$ANDROID_HOME/emulator/emulator" -list-avds | grep -Fx sky-ci
export ANDROID_SERIAL=emulator-5554
export PATH="$ANDROID_HOME/platform-tools:$PATH"
adb start-server
ulimit -c 0
screen="$RUNNER_TEMP/screen.xml"
capture="$RUNNER_TEMP/skyshelf-$flavor.png"
log="$RUNNER_TEMP/sky-emulator.log"
cleanup() {
    if [[ "$?" -ne 0 ]]; then
        local crash="$RUNNER_TEMP/sky-crashes.log"
        local status=()
        if ! kill -0 "$emulator_pid" 2>/dev/null; then status=(--exited); fi
        timeout 10 adb logcat -b events -b crash -d -v epoch > "$crash" || true
        python3 tools/incident.py "$crash" "${status[@]}" | tee -a "$GITHUB_STEP_SUMMARY" || true
        timeout 8 adb shell dumpsys activity activities | grep -m1 'ResumedActivity' || true
        timeout 8 adb shell dumpsys activity exit-info "${package:-app.skyshelf}" | head -25 || true
        timeout 10 adb logcat -b crash -d | tail -70 || true
        timeout 10 adb exec-out screencap -p > "$RUNNER_TEMP/skyshelf-$flavor-failure.png" || true
        if [[ -s "$screen" ]]; then
            grep -oE '(text|content-desc)="[^"]+"' "$screen" | head -35 || true
        fi
        grep -E 'ERROR|WARNING|Boot completed' "$log" | tail -n 20 || true
        timeout 10 adb logcat -d -s AndroidRuntime:E chromium:E | tail -n 30 || true
    fi
    timeout 10 adb emu kill || true
}
trap cleanup EXIT

# API 35 supports guest rendering. The API 36 ps16k image requires a host
# renderer. Keep Vulkan enabled for Mesa software rendering on headless CI.
"$ANDROID_HOME/emulator/emulator" -avd sky-ci -port 5554 -no-window -no-audio \
    -no-snapshot -no-boot-anim -gpu "$gpu" "${features[@]}" -accel on -cores 2 -memory "$ram" \
    > "$log" 2>&1 &
emulator_pid=$!
for ((i=0; i<120; i++)); do
    kill -0 "$emulator_pid"
    if [[ "$(timeout 4 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; then break; fi
    sleep 2
done
[[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]
if [[ "$api" == 26 ]]; then
    # Android 8 x86 lacks getconf. Read AT_PAGESZ from the 32-bit process.
    size=$(adb exec-out cat /proc/self/auxv | python3 -c 'import struct,sys; print(dict(struct.iter_unpack("<II",sys.stdin.buffer.read()))[6])')
else
    size=$(adb shell getconf PAGE_SIZE | tr -d '\r')
fi
abis=$(adb shell getprop ro.product.cpu.abilist | tr -d '\r')
grep -E 'Pkg.Revision|SystemImage.Abi' "$ANDROID_HOME/$sysdir/source.properties" >> "$GITHUB_STEP_SUMMARY"
echo "Android API $api · PAGE_SIZE=$size · ABI $abis" | tee -a "$GITHUB_STEP_SUMMARY"
[[ "$size" == "$pages" ]]
[[ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" == "$api" ]]
if [[ $pages == 16384 ]]; then
    # This Android 15 image sometimes restarts system_server during its first
    # boot. Wait for the package manager AND broadcasts before installing.
    settled=false
    for attempt in 1 2 3; do
        if timeout 10 adb shell pm path android | grep -q '^package:' &&
           timeout 150 adb shell am wait-for-broadcast-idle > "$RUNNER_TEMP/broadcast-idle.log"; then
            settled=true
            break
        fi
        sleep 12
    done
    [[ "$settled" == true ]]
fi
if [[ "$api" == 26 ]]; then
    adb shell dumpsys webviewupdate | grep -iE 'current webview|preferred webview|minimum webview' | head -6 >> "$GITHUB_STEP_SUMMARY" || true
    echo 'Проверка исходного WebView Android 8. Для современного синтаксиса JavaScript может понадобиться обновление WebView.' >> "$GITHUB_STEP_SUMMARY"
    adb shell input keyevent 82
else
    adb shell wm dismiss-keyguard
fi
if [[ -n "${SKY_PREVIOUS_APK:-}" ]]; then
    bash tests/upgrade.sh "$SKY_PREVIOUS_APK" "$apk"
    echo 'Проверен перенос журнала из 1.1.1 с одинаковой тестовой подписью.' >> "$GITHUB_STEP_SUMMARY"
else
    adb install -r -t "$apk"
fi
adb shell am start -W -n app.skyshelf/.MainActivity
sleep 6
adb shell pidof app.skyshelf
adb exec-out screencap -p > "$capture"
test -s "$capture"
for ((i=0; i<8; i++)); do
    kill -0 "$emulator_pid"
    if timeout 15 adb shell uiautomator dump /sdcard/sky.xml >/dev/null &&
       adb exec-out cat /sdcard/sky.xml > "$screen" && grep -q 'Обзор' "$screen"; then break; fi
    sleep 2
done
grep -q 'package="app.skyshelf"' "$screen"
grep -q 'Обзор' "$screen"
grep -q 'Модели' "$screen"
if [[ "$api" == 26 ]] && grep -q 'Ограниченный режим WebView' "$screen"; then
    grep -q 'Найдено моделей' "$screen"
    grep -q 'DJI Mini 4 Pro' "$screen"
    echo 'API 26 · read-only catalogue active, update WebView for journal and SDK.' | tee -a "$GITHUB_STEP_SUMMARY"
    adb exec-out screencap -p > "$capture"
    exit 0
fi
if [[ "$flavor" == hub ]]; then
    grep -q 'Сервер' "$screen"
elif grep -q 'Сервер' "$screen"; then
    echo 'Offline must not offer server access' >&2
    exit 1
fi
adb exec-out screencap -p > "$capture"
test -s "$capture"
echo "API $api ($flavor) · installed, launched, navigation verified"

# Exercise the real WebView accessibility tree rather than hard-coded coordinates.
visit() {
    local point
    point=$(python3 - "$screen" "$1" <<'PY'
from xml.etree import ElementTree as ET
import re, sys
for node in ET.parse(sys.argv[1]).iter("node"):
    if sys.argv[2] in (node.get("text"), node.get("content-desc")):
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds")))
        print((x1+x2)//2, (y1+y2)//2)
        break
else:
    raise SystemExit("Missing navigation control: "+sys.argv[2])
PY
)
    read -r x y <<< "$point"
    adb shell input tap "$x" "$y"
    for ((j=0; j<5; ++j)); do
        sleep 1
        if timeout 15 adb shell uiautomator dump /sdcard/sky.xml >/dev/null &&
           adb exec-out cat /sdcard/sky.xml > "$screen" && grep -Fq "$2" "$screen"; then
            adb exec-out screencap -p > "$RUNNER_TEMP/skyshelf-$flavor-$3.png"
            echo "API $api ($flavor) · opened $1"
            return
        fi
    done
    echo "Expected $2 after tapping $1" >&2
    return 1
}
if [[ "${SKY_STUB_16K:-}" == 1 ]]; then
    grep -q 'Автономный режим' "$screen"
    grep -q '16 КБ' "$screen"
    echo 'API 35 · PAGE_SIZE=16384 · offline fallback, stub loader not invoked' | tee -a "$GITHUB_STEP_SUMMARY"
fi
if [[ "$flavor" == hub ]]; then
    visit 'Сервер' 'Адрес сервера' server
fi
visit 'Модели' 'Сравнить' models
visit 'Сравнить матрицы камер' 'Модель или камера' sensors
visit 'Обзор' 'DJI Phantom 3 Advanced' returned

# Require an image with ARM64 translation for the original DJI APK.
if [[ "$api" == 36 ]]; then
    dji=${DJI_FLAVOR,,}
    if [[ ",$abis," != *,arm64-v8a,* ]]; then
        echo "No ARM64 ABI for the $dji installation test." | tee -a "$GITHUB_STEP_SUMMARY"
        exit 1
    fi
    package=app.skyshelf.v${dji#msdk}
    adb install -t "app/build/outputs/apk/$dji/debug/app-$dji-debug.apk"
    adb shell am start -W -n "$package/app.skyshelf.MainActivity"
    for ((i=0; i<12; i++)); do
        sleep 2
        if timeout 15 adb shell uiautomator dump /sdcard/dji.xml >/dev/null &&
           adb exec-out cat /sdcard/dji.xml > "$screen" &&
           grep -Fq "package=\"$package\"" "$screen" && grep -Fq 'не задан ключ DJI' "$screen"; then
            adb shell pidof "$package"
            visit 'Модели' 'Сравнить' "$dji-models"
            echo "$dji installed and opened at 16 KiB without a DJI key. No SDK registration." | tee -a "$GITHUB_STEP_SUMMARY"
            exit 0
        fi
    done
    echo "Missing DJI startup state in $package" >&2
    exit 1
fi
