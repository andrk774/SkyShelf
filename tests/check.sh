#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
node --check app/src/main/assets/app.js
node tools/sync-sensors.cjs --check
node tests/sensors.cjs
node tests/core.cjs
node tests/legacy.cjs
mkdir -p .work/tests
javac --release 17 -Xlint:all -Werror -d .work/tests app/src/main/java/app/skyshelf/Files.java tests/FileTest.java
java -cp .work/tests app.skyshelf.FileTest
javac --release 17 -Xlint:all -Werror -d .work/tests app/src/main/java/app/skyshelf/DjiStartup.java tests/DjiStartupTest.java
java -cp .work/tests app.skyshelf.DjiStartupTest
python3 tests/test_16k.py
javac --release 17 -Xlint:all -Werror -d .work/tests app/src/main/java/app/skyshelf/BootReport.java tests/BootReportTest.java
java -cp .work/tests app.skyshelf.BootReportTest
for script in app/src/main/assets/*.js server/static/*.js; do node --check "$script"; done
node tests/research.cjs
node tests/research-extra.cjs
node tests/equipment.cjs
node tests/journal.cjs
node tests/journal-layers.cjs
node tests/privacy.cjs
node tests/training.cjs
