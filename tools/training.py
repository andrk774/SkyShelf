#!/usr/bin/env python3
"""Build the isolated SkyShelf practice page from the Android assets, without downloads."""
import argparse
import ast
import base64
import hashlib
import re
import subprocess
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "app/src/main/assets"
BOOT = """'use strict';
const store=(key,value)=>{
  try{localStorage.setItem(key,JSON.stringify(value));return true}
  catch(_){return false}
}
const read=(key,fallback)=>{
  try{return JSON.parse(localStorage.getItem(key))||fallback}
  catch(_){return fallback}
}
"""


def digest(text):
    return base64.b64encode(hashlib.sha256(text.encode()).digest()).decode("ascii")


def page():
    style = "\n".join((ASSETS / fn).read_text(encoding="utf-8")
                      for fn in ("style.css", "desk.css", "training.css"))
    script = BOOT + (ASSETS / "training.js").read_text(encoding="utf-8") + "\nwindow.trainingView()\n"
    if "</script" in script.lower() or "</style" in style.lower():
        raise ValueError("Unexpected closing tag in embedded asset")
    return f"""<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; script-src 'sha256-{digest(script)}'; style-src 'sha256-{digest(style)}'; img-src blob:">
<title>SkyShelf · Практикум без сети</title>
<style>{style}</style>
</head>
<body>
<header><div class="row wrap"><div class="brand">SkyShelf</div><span>Учебная версия</span></div></header>
<main class="wrap"><section id="training"></section></main>
<script>{script}</script>
</body>
</html>
"""


def verify_example():
    """Verify only our own tiny C example in a disposable directory."""
    js = (ASSETS / "training.js").read_text(encoding="utf-8")
    source = ast.literal_eval(re.search(r"const source=(\[.*?\])\.join", js, re.S)[1])
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp)
        (work / "sample.c").write_text("\n".join(source) + "\n", encoding="utf-8")
        (work / "main.c").write_text(
            "int reading(int); int main(void){return reading(12)==25?0:1;}\n", encoding="utf-8")
        for level in (0, 2):
            subprocess.run(["cc", f"-O{level}", "-c", "sample.c", "-o", "sample.o"],
                           check=True, cwd=work)
            symbols = subprocess.check_output(["nm", "--defined-only", "sample.o"], cwd=work, text=True)
            if "reading" not in symbols or ("twice" in symbols) != (level == 0):
                raise RuntimeError("Unexpected optimizer result. The lesson uses GCC 14.2 on x86-64.")
            subprocess.run(["cc", "sample.o", "main.c", "-o", "example"], cwd=work, check=True)
            subprocess.run([str(work / "example")], cwd=work, check=True)
            with zipfile.ZipFile(work / "package.zip", "w") as archive:
                archive.write(work / "example", "example")
                archive.writestr("version.txt", f"Demo -O{level}\n")
            with zipfile.ZipFile(work / "package.zip") as archive:
                if archive.testzip() is not None:
                    raise RuntimeError("ZIP check failed")
            print(f"-O{level}\n{symbols.strip()}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("-o", "--output", type=Path, default=ROOT / ".work/SkyShelf-Training.html")
    parser.add_argument("--verify-example", action="store_true")
    args = parser.parse_args()
    if args.verify_example:
        verify_example()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(page().encode("utf-8"))
    print(args.output)


if __name__ == "__main__":
    main()
