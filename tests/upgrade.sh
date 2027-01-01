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
# AGP may keep its debug key in a project-specific directory. Sign disposable
# copies of both packages and the instrumentation with one throwaway key.
export SKY_PROBE_PASSWORD="$(openssl rand -hex 20)"
keytool -genkeypair -keystore "$base/probe.p12" -storepass:env SKY_PROBE_PASSWORD -storetype PKCS12 \
    -alias probe -keyalg RSA -keysize 2048 -validity 2 -dname "CN=SkyShelf CI" -noprompt
sign_probe() {
    "$tools/apksigner" sign --ks "$base/probe.p12" --ks-pass env:SKY_PROBE_PASSWORD --out "$base/$1.apk" "$2"
    "$tools/apksigner" verify "$base/$1.apk"
}
sign_probe test "$base/aligned.apk"
sign_probe previous "$1"
sign_probe current "$2"
unset SKY_PROBE_PASSWORD
adb install -t "$base/previous.apk"
adb install -t "$base/test.apk"
probe() {
    adb shell am instrument -w -e mode "$1" app.skyshelf.check/.UpgradeTest | tee "$base/$1.log"
    grep -q "sky_upgrade=$2" "$base/$1.log"
}
probe seed seeded
adb install -r -t "$base/current.apk"
probe verify verified
adb uninstall app.skyshelf.check
adb shell am force-stop app.skyshelf
echo 'Upgrade OK · saved flight, name and sample preserved'
