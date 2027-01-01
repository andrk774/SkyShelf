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
        if stored > memory or offset + stored > size or align & (align - 1):
            raise ValueError("повреждённый сегмент PT_LOAD")
        loads.append(align >= PAGE and (address - offset) % PAGE == 0)
    if not loads:
        raise ValueError("нет сегментов PT_LOAD")
    return all(loads)


def report(path):
    title = re.sub(r"[^A-Za-z0-9._-]", "_", Path(path).name)
    counts = {abi: [0, 0] for abi in MACHINES}
    errors = 0
    try:
        with ZipFile(path) as apk:
            for entry in apk.infolist():
                parts = entry.filename.split("/")
                if (len(parts) != 3 or parts[0] != "lib" or parts[1] not in MACHINES
                        or not parts[2].endswith(".so")):
                    continue
                abi = parts[1]
                try:
                    with apk.open(entry) as stream:
                        ok = aligned(stream, entry.file_size, MACHINES[abi])
                    counts[abi][0] += 1
                    counts[abi][1] += int(not ok)
                except READ_ERRORS as exc:
                    errors += 1
                    print(f"{title}: {entry.filename!r}: {exc}", file=sys.stderr)
    except READ_ERRORS as exc:
        errors += 1
        print(f"{title}: {exc}", file=sys.stderr)
    results = [f"{abi} — ограничение у {bad} из {total}" if bad else f"{abi} — {total} из {total} выровнены"
               for abi, (total, bad) in counts.items() if total]
    if errors:
        results.append(f"**ошибок чтения — {errors}**")
    print(f"- `{title}` — " + ", ".join(results or ["нет библиотек arm64-v8a или x86_64"]))
    return errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", nargs="+")
    args = parser.parse_args()
    print("### Выравнивание сегментов ELF для страниц 16 КБ\n")
    sys.exit(int(sum(report(path) for path in args.apk) > 0))
