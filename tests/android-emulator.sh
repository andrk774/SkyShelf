#!/usr/bin/env bash
# Smoke test on a new GitHub-hosted runner. Never use a connected phone.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
case "$1" in Hub|Offline) flavor=${1,,} ;; *) exit 2 ;; esac
apk="app/build/outputs/apk/$flavor/debug/app-$flavor-debug.apk"
test -s "$apk"
if [[ ! -w /dev/kvm ]]; then
    sudo setfacl -m "u:$(id -un):rw" /dev/kvm
fi
image='system-images;android-35;google_apis;x86_64'
sdkmanager "emulator" "platform-tools" "$image" > "$RUNNER_TEMP/sdk-install.log"
echo no | avdmanager create avd -n sky-ci -k "$image" -d pixel_6
export ANDROID_SERIAL=emulator-5554
export PATH="$ANDROID_HOME/platform-tools:$PATH"
adb start-server
"$ANDROID_HOME/emulator/emulator" -avd sky-ci -port 5554 -no-window -no-audio \
    -no-snapshot -no-boot-anim -gpu swiftshader_indirect -accel on -cores 2 -memory 2048 \
    > "$RUNNER_TEMP/sky-emulator.log" 2>&1 &
emulator_pid=$!
cleanup() {
    if [[ "$?" -ne 0 ]]; then
        tail -n 40 "$RUNNER_TEMP/sky-emulator.log"
        timeout 10 adb logcat -d -s AndroidRuntime:E chromium:E | tail -n 50 || true
    fi
    timeout 10 adb emu kill || true
}
trap cleanup EXIT
for ((i=0; i<120; i++)); do
    kill -0 "$emulator_pid"
    if [[ "$(timeout 4 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; then break; fi
    sleep 2
done
[[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]
adb shell input keyevent 82
adb install -r -t "$apk"
adb shell am start -W -n app.skyshelf/.MainActivity
screen="$RUNNER_TEMP/screen.xml"
for ((i=0; i<10; i++)); do
    sleep 2
    if timeout 15 adb shell uiautomator dump /sdcard/sky.xml >/dev/null &&
       adb exec-out cat /sdcard/sky.xml > "$screen" && grep -q 'Обзор' "$screen"; then break; fi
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
adb shell pidof app.skyshelf
adb exec-out screencap -p > "$RUNNER_TEMP/skyshelf-$flavor.png"
test -s "$RUNNER_TEMP/skyshelf-$flavor.png"
echo "Android 15 ($flavor) · installed, launched, navigation verified"
