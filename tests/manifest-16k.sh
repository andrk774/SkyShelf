#!/usr/bin/env bash
# Inspect the linked manifest, including values merged from DJI AARs.
set -euo pipefail
flavor=$1
shift
[[ $# -gt 0 ]]
for apk in "$@"; do
    manifest=$("$ANDROID_HOME/build-tools/35.0.0/aapt2" dump xmltree --file AndroidManifest.xml "$apk")
    case "$flavor" in
        msdk4|msdk5)
            if ! grep -Eq 'android:pageSizeCompat\(0x[[:xdigit:]]+\)=(0x0*20|32)$' <<< "$manifest"; then
                echo "Missing application pageSizeCompat=enabled in $apk" >&2
                exit 1
            fi
            grep -Eq 'android:extractNativeLibs\(0x[[:xdigit:]]+\)=true' <<< "$manifest"
            ;;
        offline|hub)
            if grep -q 'android:pageSizeCompat' <<< "$manifest"; then
                echo "Unexpected compatibility override in $apk" >&2
                exit 1
            fi
            ;;
        *) exit 2 ;;
    esac
    echo "Manifest OK · $(basename "$apk")"
done
