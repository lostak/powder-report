#!/usr/bin/env bash
# This build's updater against a local server (test copies 900 and 901, throwaway key): starts with no
# signal, must retry, must not close the app while it is open, then updates with no taps and keeps scores.
set -uo pipefail
P=com.lostak.powerrank; ok=1; cd "$(dirname "$0")"
fail() { echo "FAIL: $1"; ok=0; }
vc() { adb shell dumpsys package $P | grep -oE 'versionCode=[0-9]+' | head -1 | cut -d= -f2; }
look() { adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb exec-out cat /sdcard/u.xml > /tmp/u.xml; }
adb uninstall $P >/dev/null 2>&1; adb install old.apk; adb shell appops set $P REQUEST_INSTALL_PACKAGES allow; adb logcat -c
adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 8; look
grep -q 'automatic updates' /tmp/u.xml && fail "banner shown although updates are already allowed"
read -r x y < <(python3 -c "
import re;n=[n for n in re.findall(r'<node [^>]*>',open('/tmp/u.xml').read()) if 'text=\"10\"' in n][0]
a=list(map(int,re.findall(r'\d+',re.search(r'bounds=\"([^\"]*)\"',n)[1])));print((a[0]+a[2])//2,(a[1]+a[3])//2)")
adb shell input tap $x $y; sleep 2; adb shell input text 3
(cd live && exec python3 -m http.server 8765) >/tmp/server.log 2>&1 & S=$!; trap 'kill $S' EXIT
for i in $(seq 1 30); do adb logcat -d | grep -q 'PowerRankUpdate: ready 901' && break; sleep 3; done
adb logcat -d | grep -q 'PowerRankUpdate: check failed' || fail "expected a first check with no signal"
adb logcat -d | grep -q 'PowerRankUpdate: ready 901' || fail "never retried after the signal came back"
sleep 5; [ "$(vc)" = 900 ] || fail "updated while the app was open"
adb shell input keyevent 3
for i in $(seq 1 20); do [ "$(vc)" = 901 ] && break; sleep 2; done
[ "$(vc)" = 901 ] && echo "updated to $(vc) with no taps after leaving the app" || fail "still $(vc)"
adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 8; look; grep -q 'text="110"' /tmp/u.xml || fail "scores lost in the update"
adb logcat -d | grep PowerRankUpdate | tail -8; adb logcat -d | grep -qE "Process: $P|ANR in $P" && fail "the app crashed or hung"
[ $ok = 1 ] && echo "SELF-UPDATE CHECK PASSED" || exit 1
