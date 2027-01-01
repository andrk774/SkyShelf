"""Prepare a throwaway Offline project for an Android 15 large-page test only."""
from pathlib import Path
import shutil
import subprocess
import sys

dst=Path(sys.argv[1])
dst.mkdir(parents=True,exist_ok=False)
for name in ['gradlew','settings.gradle','build.gradle','gradle.properties']:
    shutil.copy2(name,dst)
for name in ['gradle','app/src','server/static']:
    shutil.copytree(name,dst/name)
shutil.copy2('app/build.gradle',dst/'app')
driver=dst/'app/src/offline/java/app/skyshelf/Driver.java'
text=driver.read_text()
assert 'return "—";' in text and 'void install(Application app) {}' in text
driver.write_text(text.replace('return "—";','return "4";').replace(
    'void install(Application app) {}',
    'void install(Application app) { throw new AssertionError("Unexpected SDK load"); }'))
(dst/'app/src/offline/AndroidManifest.xml').write_text(
    '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application>'
    '<meta-data android:name="com.dji.sdk.API_KEY" android:value="stub" />'
    '</application></manifest>')
subprocess.run(['./gradlew','--no-daemon','--max-workers=2',':app:assembleOfflineDebug'],cwd=dst,check=True)
