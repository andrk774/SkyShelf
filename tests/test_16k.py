"""Exercise the ELF gate against tiny APKs with synthetic ELF64 segments."""
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest
from zipfile import ZipFile


CHECK = Path(__file__).resolve().parents[1] / "tools" / "check_16k.py"
V4 = "lib/arm64-v8a/libFR.so"
V5 = "lib/arm64-v8a/libwpmz_jni.so"


def elf(*alignments, machine=183, address=0):
    size = 64 + 56 * len(alignments)
    header = struct.pack("<16sHHIQQQIHHHHHH", b"\x7fELF\x02\x01\x01", 3, machine, 1,
                         0, 64, 0, 0, 64, 56, len(alignments), 0, 0, 0)
    return header + b"".join(struct.pack("<IIQQQQQQ", 1, 5, 0, address, 0, size, size, align)
                              for align in alignments)


class AlignmentTest(unittest.TestCase):
    def check(self, files, *options, status=0):
        with tempfile.TemporaryDirectory() as work:
            apk = Path(work) / "test.apk"
            with ZipFile(apk, "w") as out:
                for name, content in files.items():
                    out.writestr(name, content)
            result = subprocess.run([sys.executable, CHECK, *options, apk],
                                    capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, status, result.stdout + result.stderr)
            return result.stdout + result.stderr

    def test_bundle_splits(self):
        with tempfile.TemporaryDirectory() as work:
            base = Path(work)/'base.apk'
            arm = Path(work)/'arm.apk'
            bundle = Path(work)/'app.apks'
            with ZipFile(base,'w') as z:
                z.writestr('classes.dex',b'fixture')
            with ZipFile(arm,'w') as z:
                z.writestr(V4,elf(4096))
            with ZipFile(bundle,'w') as z:
                z.write(base,'splits/base.apk')
                z.write(arm,'splits/arm64.apk')
            for args,code in [([],0),(['--strict'],1)]:
                p=subprocess.run([sys.executable,CHECK,'--flavor','msdk4',*args,bundle],capture_output=True)
                self.assertEqual(p.returncode,code)
                self.assertIn(b'splits/arm64.apk',p.stdout)

    def test_report_and_strict(self):
        files = {V4: elf(65536, 4096)}
        self.assertIn("libFR.so", self.check(files))
        self.check(files, "--strict", status=1)
        self.check({V4: elf(16384, 65536)}, "--strict")
        self.check({V4: elf(16384, address=4096)}, "--strict", status=1)

    def test_vendor_exception_is_specific_to_name_flavor_and_abi(self):
        for name, flavor in [(V4, "msdk4"), (V5, "msdk5")]:
            self.check({name: elf(4096)}, "--flavor", flavor)
            self.check({name: elf(16384)}, "--flavor", flavor)
            self.check({name: elf(4096)}, "--flavor", flavor, "--strict", status=1)
        self.assertIn("libFR.so", self.check({V4: elf(4096)}, "--flavor", "msdk5", status=1))
        self.check({V4: elf(16384), "lib/x86_64/libFR.so": elf(4096, machine=62)},
                   "--flavor", "msdk4", status=1)
        # A replacement with the same number of unaligned libraries is a regression too.
        self.assertIn("libNew.so", self.check({"lib/arm64-v8a/libNew.so": elf(4096)},
                                              "--flavor", "msdk4", status=1))

    def test_flavor_cannot_lose_or_gain_native_dependencies_silently(self):
        for flavor in ("msdk4", "msdk5"):
            self.check({"lib/armeabi-v7a/libFR.so": b"32-bit"}, "--flavor", flavor, status=1)
        for flavor in ("offline", "hub"):
            self.check({"classes.dex": b""}, "--flavor", flavor)
            self.check({V4: elf(16384)}, "--flavor", flavor, status=1)
            self.check({"lib/armeabi-v7a/libFR.so": b"32-bit"}, "--flavor", flavor, status=1)

    def test_vendor_exception_cannot_hide_malformed_elf(self):
        for content in (b"bad", elf(4096, machine=62), elf(4097), elf(4096, address=1), elf(4096)[:-1]):
            self.check({V4: content}, "--flavor", "msdk4", status=1)


if __name__ == "__main__":
    unittest.main()
