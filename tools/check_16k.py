"""Report ELF64 PT_LOAD alignment in Android APKs, independently of ZIP alignment."""
import argparse
from pathlib import Path
import re
import struct
import sys
from zipfile import BadZipFile, ZipFile
import zlib

PAGE = 16384
MACHINES = {"arm64-v8a": 183, "x86_64": 62}
# ARM64 libraries in the pinned DJI artifacts. A vendor update may fix any
# subset. Never accept a new incompatible library just because totals match.
DJI_ARM64 = {
    "msdk4": {  # dji-sdk 4.18
        "libDJICSDKCommon.so", "libDJIFlySafeCore.so", "libDJIMOP.so", "libDJISDKLOGJNI.so",
        "libDJIUpgradeCore.so", "libDJIUpgradeJNI.so", "libDJIWaypointV2Core.so", "libFR.so",
        "libFRCorkscrew.so", "libFlyForbid.so", "libGroudStation.so", "libSDKRelativeJNI.so",
        "libSdkyclx_clx.so", "libUpgradeVerify.so", "libdjifs_jni.so", "libdjivideo.so",
        "libsfjni.so", "libyuv2.so",
    },
    "msdk5": {  # dji-sdk-v5-aircraft 5.21.0 and wpmzsdk 1.0.5.4
        "libPPAL.so", "libVolcEngineRTCLite.so", "libagora-rtsa-sdk.so", "libc++.so",
        "libcrypto.so", "libcurl.so", "libmrtc_onvif.so", "liboctomap.so", "liboctomath.so",
        "libppal-jni.so", "libssl.so", "libwpmz_jni.so",
    },
}
HEADER = struct.Struct("<16sHHIQQQIHHHHHH")
SEGMENT = struct.Struct("<IIQQQQQQ")
READ_ERRORS = (OSError, ValueError, BadZipFile, EOFError, RuntimeError, struct.error, zlib.error)


def aligned(stream, size, machine):
    ident, kind, arch, version, _, start, _, _, length, stride, count, *_ = HEADER.unpack(
        stream.read(HEADER.size))
    if (ident[:7] != b"\x7fELF\x02\x01\x01" or arch != machine or kind != 3
            or version != 1 or length != HEADER.size):
        raise ValueError("неверный заголовок ELF64 или ABI")
    end = start + count * stride
    if (stride != SEGMENT.size or not 0 < count < 65535 or start < HEADER.size
            or end > min(size, 8 * 1024 * 1024)):
        raise ValueError("неверная или неподдерживаемая таблица сегментов")
    stream.seek(start)
    loads = []
    for _ in range(count):
        typ, _, offset, address, _, stored, memory, align = SEGMENT.unpack(stream.read(stride))
        if typ != 1:  # PT_LOAD
            continue
        # The exceptions cover 4 KiB libraries, never segments unusable even on 4 KiB.
        if (stored > memory or offset + stored > size or align & (align - 1)
                or (address - offset) % 4096):
            raise ValueError("повреждённый сегмент PT_LOAD")
        loads.append(align >= PAGE and (address - offset) % PAGE == 0)
    if not loads:
        raise ValueError("нет сегментов PT_LOAD")
    return all(loads)


def report(path, flavor=None, strict=False):
    title = re.sub(r"[^A-Za-z0-9._-]", "_", Path(path).name)
    counts = {abi: [0, 0] for abi in MACHINES}
    limited = []
    violations = []
    errors = 0
    try:
        with ZipFile(path) as apk:
            for entry in apk.infolist():
                parts = entry.filename.split("/")
                if len(parts) != 3 or parts[0] != "lib" or not parts[2].endswith(".so"):
                    continue
                if flavor in ("offline", "hub"):
                    violations.append(f"неожиданная нативная библиотека {entry.filename!r}")
                abi, name = parts[1:]
                if abi not in MACHINES:
                    continue
                try:
                    with apk.open(entry) as stream:
                        ok = aligned(stream, entry.file_size, MACHINES[abi])
                    counts[abi][0] += 1
                    counts[abi][1] += int(not ok)
                    if not ok:
                        limited.append(re.sub(r"[^A-Za-z0-9._+/-]", "_", f"{abi}/{name}"))
                        known = abi == "arm64-v8a" and name in DJI_ARM64.get(flavor, ())
                        if strict or (flavor in DJI_ARM64 and not known):
                            violations.append(f"нет выравнивания 16 КБ у {entry.filename!r}")
                except READ_ERRORS as exc:
                    errors += 1
                    print(f"{title}: {entry.filename!r}: {exc}", file=sys.stderr)
    except READ_ERRORS as exc:
        errors += 1
        print(f"{title}: {exc}", file=sys.stderr)
    if flavor in DJI_ARM64 and not counts["arm64-v8a"][0]:
        violations.append("отсутствуют библиотеки arm64-v8a")
    for issue in violations:
        print(f"{title}: {issue}", file=sys.stderr)
    results = [f"{abi} — ограничение у {bad} из {total}" if bad else f"{abi} — {total} из {total} выровнены"
               for abi, (total, bad) in counts.items() if total]
    if errors:
        results.append(f"**ошибок чтения — {errors}**")
    if violations:
        results.append(f"**нарушений требований сборки — {len(violations)}**")
    print(f"- `{title}` — " + ", ".join(results or ["нет библиотек arm64-v8a или x86_64"]))
    if limited:
        print("  - Ограничения 16 КБ у " + ", ".join(f"`{name}`" for name in sorted(limited)))
    return errors + len(violations)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--flavor", choices=("offline", "hub", *DJI_ARM64),
                        help="Enforce native library policy for this build variant")
    parser.add_argument("--strict", action="store_true",
                        help="Fail on any misaligned ELF64 library, including known DJI libraries")
    parser.add_argument("apk", nargs="+")
    args = parser.parse_args()
    print("### Выравнивание сегментов ELF для страниц 16 КБ\n")
    sys.exit(int(sum(report(path, args.flavor, args.strict) for path in args.apk) > 0))
