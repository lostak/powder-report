#!/usr/bin/env bash
# This build's updater against a local server (test copies 900 and 901, throwaway key): starts with no
# signal, must retry, must not close the app while it is open, then updates with no taps and keeps scores.
set -uo pipefail
P=com.lostak.powerrank; ok=1; cd "$(dirname "$0")"
fail() { echo "FAIL: $1"; ok=0; }
vc() { adb shell dumpsys package $P | grep -oE 'versionCode=[0-9]+' | head -1 | cut -d= -f2; }
# the overall total on screen: the number after "Column total"; retried while the page is loading
total() { local t; for i in 1 2 3 4 5; do look; t=$(python3 -c "
import re;t=[x for x in re.findall(r' text=\"([^\"]*)\"',open('/tmp/u.xml').read()) if x]
print(t[t.index('Column total')+1] if 'Column total' in t else '')"); [ -n "$t" ] && break; sleep 3; done
  [ -n "$t" ] || see >&2; echo "${t:-none}"; }
see() { echo "dump said: $D"; head -c 1500 /tmp/u.xml; echo; adb shell dumpsys window | grep -E 'mCurrentFocus|mFocusedApp'; adb exec-out screencap -p > /tmp/x.png; echo "-----BEGIN see$((++N))-----"; base64 -w 200 /tmp/x.png; echo "-----END see-----"; }
N=0; D=''

type3() { # put a 3 in the first box (Skiing, Fun: 10 -> 3), so the total goes from 117 to 110
  total >/dev/null; read -r x y < <(python3 -c "
import re;n=[n for n in re.findall(r'<node [^>]*>',open('/tmp/u.xml').read()) if 'text=\"10\"' in n and 'EditText' in n][0]
a=list(map(int,re.findall(r'\d+',re.search(r'bounds=\"([^\"]*)\"',n)[1])));print((a[0]+a[2])//2,(a[1]+a[3])//2)")
  adb shell input tap $x $y; sleep 3; adb shell input text 3; sleep 2; }
look() { adb shell rm -f /sdcard/u.xml; D=$(adb shell uiautomator dump /sdcard/u.xml 2>&1); adb exec-out cat /sdcard/u.xml > /tmp/u.xml; }
. ../settle.sh
if [ -f /tmp/live.apk ]; then
  echo "== this build over the live release"
  adb install /tmp/live.apk; adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 10
  type3; t=$(total); echo "live release, total $t"; [ "$t" = 110 ] || fail "typing did not land"
  sleep 6; adb install -r ../PowerRank.apk; adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 8
  t=$(total); echo "this build, total $t"; [ "$t" = 110 ] || fail "rankings lost when updating the live release"
fi
echo "== self-update"
adb uninstall $P >/dev/null 2>&1; adb install old.apk; adb shell appops set $P REQUEST_INSTALL_PACKAGES allow; adb logcat -c
adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 8; look
grep -q 'automatic updates' /tmp/u.xml && fail "banner shown although updates are already allowed"
type3; t=$(total); echo "typed, total $t"; [ "$t" = 110 ] || fail "typing did not land"
(cd live && exec python3 -m http.server 8765) >/tmp/server.log 2>&1 & S=$!; trap 'kill $S' EXIT
for i in $(seq 1 30); do adb logcat -d | grep -q 'PowerRankUpdate: ready 901' && break; sleep 3; done
adb logcat -d | grep -q 'PowerRankUpdate: check failed' || fail "expected a first check with no signal"
adb logcat -d | grep -q 'PowerRankUpdate: ready 901' || fail "never retried after the signal came back"
sleep 5; [ "$(vc)" = 900 ] || fail "updated while the app was open"
adb shell input keyevent 3
for i in $(seq 1 20); do [ "$(vc)" = 901 ] && break; sleep 2; done
[ "$(vc)" = 901 ] && echo "updated to $(vc) with no taps after leaving the app" || fail "still $(vc)"
adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 8; t=$(total); echo "after the update, total $t"; [ "$t" = 110 ] || { fail "scores lost in the update"; adb exec-out screencap -p > /tmp/x.png; echo "-----BEGIN lost-----"; base64 -w 200 /tmp/x.png; echo "-----END lost-----"; }
adb logcat -d | grep PowerRankUpdate | tail -8; adb logcat -d | grep -qE "Process: $P|ANR in $P" && fail "the app crashed or hung"
[ $ok = 1 ] && echo "SELF-UPDATE CHECK PASSED" || exit 1
