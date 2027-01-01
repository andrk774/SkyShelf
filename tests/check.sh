#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
node --check app/src/main/assets/app.js
node tests/core.cjs
mkdir -p .work/tests
javac --release 17 -Xlint:all -Werror -d .work/tests app/src/main/java/app/skyshelf/Files.java tests/FileTest.java
java -cp .work/tests app.skyshelf.FileTest
javac --release 17 -Xlint:all -Werror -d .work/tests app/src/main/java/app/skyshelf/DjiStartup.java tests/DjiStartupTest.java
java -cp .work/tests app.skyshelf.DjiStartupTest
python3 tests/test_16k.py
