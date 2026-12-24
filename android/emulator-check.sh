#!/usr/bin/env bash
# Runs on GitHub's emulated phone: the settings screen, a sample board, then the real screensaver with live data near JFK airport.
set -euxo pipefail
P=com.planesandscores.app
mkdir -p screens
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb logcat -c
adb shell am start -W -n $P/.MainActivity; sleep 5
adb exec-out screencap -p > screens/1-settings.png
adb shell am force-stop $P
adb shell am start -W -n $P/.MainActivity --es demo plane; sleep 12
adb exec-out screencap -p > screens/2-sample.png
adb shell am force-stop $P
echo '<map><int name="lat_milli" value="40640" /><int name="lon_milli" value="-73780" /><int name="radius_mi" value="12" /><int name="night_start" value="3" /><int name="night_end" value="3" /></map>' > board.xml
adb push board.xml /data/local/tmp/board.xml
adb shell "run-as $P mkdir -p shared_prefs; run-as $P cp /data/local/tmp/board.xml shared_prefs/board.xml"
adb shell settings put secure screensaver_enabled 1
adb shell settings put secure screensaver_components $P/$P.BoardDreamService
adb root; adb wait-for-device   # only needed to start a screensaver by command
adb shell cmd dreams start-dreaming; sleep 25
adb exec-out screencap -p > screens/3-screensaver.png
adb shell dumpsys dreams > screens/dreams.txt
adb logcat -d -s BoardView:D AndroidRuntime:E > screens/log.txt
cat screens/log.txt
grep -q "$P" screens/dreams.txt
if grep -qE 'FATAL EXCEPTION|Uncaught|SyntaxError' screens/log.txt; then echo "The app crashed or the page failed"; exit 1; fi
