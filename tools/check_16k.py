"""Report ELF64 PT_LOAD alignment in Android APKs, independently of ZIP alignment."""
import argparse
from pathlib import Path
import re
import struct
import sys
import tempfile
import shutil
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


def report_set(path, flavor=None, strict=False):
    """Check every split in a bundletool .apks, including ABI-only splits."""
    if not str(path).endswith('.apks'):
        return report(path,flavor,strict)
    seen,errors=0,0
    arm64=False
    try:
        with ZipFile(path) as bundle, tempfile.TemporaryDirectory() as folder:
            for item in bundle.infolist():
                if not item.filename.endswith('.apk'):
                    continue
                if item.file_size>1024**3 or seen>=2048:
                    raise ValueError('превышен лимит проверяемого набора APK')
                temp=Path(folder)/f'split-{seen}.apk'
                with bundle.open(item) as source, temp.open('wb') as target:
                    shutil.copyfileobj(source,target,1024*1024)
                print(f"Проверка части {seen} · {re.sub('[^A-Za-z0-9_.+/-]', '_', item.filename)}")
                with ZipFile(temp) as apk:
                    arm64 |= any(n.startswith('lib/arm64-v8a/') and n.endswith('.so') for n in apk.namelist())
                errors+=report(temp,flavor,strict,split=True)
                temp.unlink()
                seen+=1
    except READ_ERRORS as exc:
        print(f'Ошибка чтения набора APK · {exc}',file=sys.stderr)
        return errors+1
    if not seen or (flavor in DJI_ARM64 and not arm64):
        print('Нет требуемых частей APK',file=sys.stderr)
        errors+=1
    return errors


def report(path, flavor=None, strict=False, split=False):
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
    if not split and flavor in DJI_ARM64 and not counts["arm64-v8a"][0]:
        violations.append("отсутствуют библиотеки arm64-v8a")
    for issue in violations:
        print(f"{title}: {issue}", file=sys.stderr)
    results = [f"{abi} — ограничение у {bad} из {total}" if bad else f"{abi} — {total} из {total} выровнены"
               for abi, (total, bad) in counts.items() if total]
    if not split and flavor in DJI_ARM64:
        actual = {x.split("/",1)[1] for x in limited if x.startswith("arm64-v8a/")}
        baseline = DJI_ARM64[flavor]
        if not errors and counts["arm64-v8a"][0]:
            for status, values in (("Больше не в списке ограничений", baseline - actual),
                                   ("Новые ограничения", actual - baseline)):
                print(f"- {title} · {status} относительно 1.1.1 · " + (", ".join(sorted(values)) or "нет"))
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
    sys.exit(int(sum(report_set(path, args.flavor, args.strict) for path in args.apk) > 0))
