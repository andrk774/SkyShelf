#!/usr/bin/env bash
# Use a new emulator only. Caller supplies two APKs sharing a debug signature.
set -euo pipefail
[[ "${ANDROID_SERIAL:-}" == emulator-* && "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" == 1 ]]
if adb shell pm path app.skyshelf | grep -q package:; then
    echo 'The upgrade test requires a clean emulator.' >&2
    exit 1
fi
base=$(mktemp -d)
tools="$ANDROID_HOME/build-tools/35.0.0"
api="$ANDROID_HOME/platforms/android-36/android.jar"
mkdir -p "$base/classes"
printf '%s\n' '<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="app.skyshelf.check"><application android:debuggable="true"/><instrumentation android:name=".UpgradeTest" android:targetPackage="app.skyshelf"/></manifest>' > "$base/AndroidManifest.xml"
javac --release 17 -cp "$api" -d "$base/classes" tests/UpgradeTest.java
jar cf "$base/test.jar" -C "$base/classes" .
"$tools/d8" --min-api 26 --lib "$api" --output "$base" "$base/test.jar"
"$tools/aapt2" link -o "$base/probe.apk" --manifest "$base/AndroidManifest.xml" --min-sdk-version 26 --target-sdk-version 35 -I "$api"
(cd "$base" && zip -q probe.apk classes.dex)
"$tools/zipalign" -f 4 "$base/probe.apk" "$base/aligned.apk"
"$tools/apksigner" sign --ks "${ANDROID_USER_HOME:-$HOME/.android}/debug.keystore" --ks-pass pass:android --out "$base/test.apk" "$base/aligned.apk"
adb install -t "$1"
adb install -t "$base/test.apk"
probe() {
    adb shell am instrument -w -e mode "$1" app.skyshelf.check/.UpgradeTest | tee "$base/$1.log"
    grep -q "sky_upgrade=$2" "$base/$1.log"
}
probe seed seeded
adb install -r -t "$2"
probe verify verified
adb uninstall app.skyshelf.check
adb shell am force-stop app.skyshelf
echo 'Upgrade OK · saved flight, name and sample preserved'
