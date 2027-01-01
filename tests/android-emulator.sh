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
image='system-images;android-35;google_apis;x86_64'
sdkmanager "emulator" "platform-tools" "$image" > "$RUNNER_TEMP/sdk-install.log"
# This API 35 system image may not ship the device catalogue used by avdmanager.
# Define one isolated phone profile without changing default Android SDK settings.
export ANDROID_AVD_HOME="$RUNNER_TEMP/sky-avds"
avd="$ANDROID_AVD_HOME/sky-ci.avd"
mkdir -p "$avd"
test -f "$ANDROID_HOME/system-images/android-35/google_apis/x86_64/system.img"
cat > "$ANDROID_AVD_HOME/sky-ci.ini" <<AVD
avd.ini.encoding=UTF-8
path=$avd
target=android-35
AVD
cat > "$avd/config.ini" <<'AVD'
AvdId=sky-ci
avd.ini.displayname=SkyShelf CI
abi.type=x86_64
hw.cpu.arch=x86_64
hw.cpu.ncore=2
hw.ramSize=2048
hw.lcd.width=720
hw.lcd.height=1560
hw.lcd.density=280
hw.keyboard=yes
hw.gpu.enabled=no
hw.gpu.mode=off
hw.camera.front=none
hw.camera.back=none
disk.dataPartition.size=2G
image.sysdir.1=system-images/android-35/google_apis/x86_64/
tag.id=google_apis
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
        timeout 8 adb shell dumpsys activity activities | grep -m1 'mResumedActivity' || true
        grep -E 'ERROR|WARNING|Boot completed' "$log" | tail -n 20 || true
        timeout 10 adb logcat -d -s AndroidRuntime:E chromium:E | tail -n 30 || true
    fi
    timeout 10 adb emu kill || true
}
trap cleanup EXIT

# Run rendering in the guest. Avoid the host Vulkan/color-buffer path on CI.
"$ANDROID_HOME/emulator/emulator" -avd sky-ci -port 5554 -no-window -no-audio \
    -no-snapshot -no-boot-anim -gpu off -feature -Vulkan -accel on -cores 2 -memory 2048 \
    > "$log" 2>&1 &
emulator_pid=$!
for ((i=0; i<120; i++)); do
    kill -0 "$emulator_pid"
    if [[ "$(timeout 4 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; then break; fi
    sleep 2
done
[[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]
adb shell wm dismiss-keyguard
adb install -r -t "$apk"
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
if [[ "$flavor" == hub ]]; then
    grep -q 'Сервер' "$screen"
elif grep -q 'Сервер' "$screen"; then
    echo 'Offline must not offer server access' >&2
    exit 1
fi
adb exec-out screencap -p > "$capture"
test -s "$capture"
echo "Android 15 ($flavor) · installed, launched, navigation verified"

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
            echo "Android 15 ($flavor) · opened $1"
            return
        fi
    done
    echo "Expected $2 after tapping $1" >&2
    return 1
}
if [[ "$flavor" == hub ]]; then
    visit 'Сервер' 'Адрес сервера' server
else
    visit 'Модели' 'Сравнить' models
fi
visit 'Обзор' 'DJI Phantom 3 Advanced' returned
