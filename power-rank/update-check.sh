#!/usr/bin/env bash
# Install the previous release, allow updates, and let it update itself to the live one with no taps. Scores must survive.
set -uo pipefail
P=com.lostak.powerrank; ok=1; cd "$(dirname "$0")"
want=$(python3 -c "import json;print(json.load(open('version.json'))['versionCode'])")
vc() { adb shell dumpsys package $P | grep -oE 'versionCode=[0-9]+' | head -1 | cut -d= -f2; }
wait_for() { for i in $(seq 1 "$1"); do [ "$(vc)" = "$want" ] && return 0; sleep 3; done; return 1; }
tap() { adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb exec-out cat /sdcard/u.xml | python3 -c '
import re,sys
for n in re.findall(r"<node [^>]*>",sys.stdin.read()):
    if re.search(r"text=\"(%s)\""%sys.argv[1],n):
        a=list(map(int,re.findall(r"\d+",re.search(r"bounds=\"([^\"]*)\"",n)[1])));print((a[0]+a[2])//2,(a[1]+a[3])//2);break' "$1" | { read -r x y && adb shell input tap $x $y; }; }
for i in $(seq 1 40); do curl -sfL https://raw.githubusercontent.com/lostak/powder-report/main/power-rank/version.json | grep -q "\"versionCode\":$want," && break; sleep 10; done
# GitHub keeps a separate 5-minute copy for apps that ask for it compressed
for i in $(seq 1 40); do curl -sfL --compressed https://raw.githubusercontent.com/lostak/powder-report/main/power-rank/version.json | grep -q "\"versionCode\":$want," && break; sleep 10; done
open_app() { adb shell am start -W -n $P/.MainActivity >/dev/null; }
. ./settle.sh
for i in $(seq 1 20); do adb shell ping -c1 -W2 raw.githubusercontent.com >/dev/null 2>&1 && break; sleep 3; done

adb install -r /tmp/old.apk; echo "installed $(vc), want $want"; adb logcat -c
# type a score while updates are still off, so the old version is the one that saves it
adb shell appops set $P REQUEST_INSTALL_PACKAGES deny; open_app; sleep 8
tap 10 && sleep 2 && adb shell input text 3; sleep 3; adb shell am force-stop $P; [ "$(vc)" = "$want" ] && { echo "FAIL: updated before it was allowed"; ok=0; }
adb shell appops set $P REQUEST_INSTALL_PACKAGES allow; open_app; sleep 15; adb shell input keyevent 3
wait_for 10 || { open_app; sleep 15; adb shell input keyevent 3; wait_for 20; }
[ "$(vc)" = "$want" ] && echo "updated to $(vc) with no taps" || { echo "FAIL: still $(vc)"; ok=0; }
sleep 3; open_app; sleep 8; adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1
adb exec-out cat /sdcard/u.xml > /tmp/u.xml; grep -q 'text="110"' /tmp/u.xml && echo "scores kept" || { echo "FAIL: scores lost in the update"; ok=0; }
adb logcat -d | grep PowerRankUpdate | tail -8
[ $ok = 1 ] && echo "UPDATE CHECK PASSED" || exit 1
