#!/usr/bin/env bash
# This build's updater against a local server (test copies 900 and 901, throwaway key): starts with no
# signal, must retry, must not close the app while it is open, then updates with no taps and keeps scores.
set -uo pipefail
P=com.lostak.powerrank; ok=1; cd "$(dirname "$0")"
fail() { echo "FAIL: $1"; ok=0; }
vc() { adb shell dumpsys package $P | grep -oE 'versionCode=[0-9]+' | head -1 | cut -d= -f2; }
. ../lib.sh
. ../settle.sh
if [ -f /tmp/live.apk ]; then
  echo "== this build over the live release"
  adb install /tmp/live.apk; adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 10
  type3; t=$(total); echo "live release, total $t"; [ "$t" = 110 ] || fail "typing did not land"
  sleep 8; adb install -r ../PowerRank.apk; adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 8
  t=$(total); echo "this build, total $t"; [ "$t" = 110 ] || fail "rankings lost when updating the live release"
fi
echo "== self-update"
adb uninstall $P >/dev/null 2>&1; sleep 5; adb install old.apk
# Android clears the old copy's permissions a little after an uninstall, which can wipe a new one: set it until it stays.
allowed() { adb shell appops get $P REQUEST_INSTALL_PACKAGES | grep -q 'REQUEST_INSTALL_PACKAGES: allow'; }
for i in 1 2 3 4 5 6; do adb shell appops set $P REQUEST_INSTALL_PACKAGES allow; sleep 4; allowed && { sleep 4; allowed; } && break; echo "install permission was wiped, setting it again"; done
allowed || fail "test setup: the install permission does not stay on"
adb logcat -c
adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 8; look
grep -q 'automatic updates' /tmp/u.xml && fail "banner shown although updates are already allowed"
type3; adb shell am force-stop $P   # killed right after typing: the score must already be on disk
adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 6
t=$(total); echo "typed, killed, reopened: total $t"; [ "$t" = 110 ] || fail "a score typed just before the app was killed is lost"
(cd live && exec python3 -m http.server 8765) >/tmp/server.log 2>&1 & S=$!; trap 'kill $S' EXIT
for i in $(seq 1 30); do adb logcat -d | grep -q 'PowerRankUpdate: ready 901' && break; sleep 3; done
adb logcat -d | grep -q 'PowerRankUpdate: check failed' || fail "expected a first check with no signal"
adb logcat -d | grep -q 'PowerRankUpdate: ready 901' || fail "never retried after the signal came back"
sleep 5; [ "$(vc)" = 900 ] || fail "updated while the app was open"
echo "install permission on leaving: $(adb shell appops get $P REQUEST_INSTALL_PACKAGES | head -1)"
adb shell input keyevent 3
for i in $(seq 1 20); do [ "$(vc)" = 901 ] && break; sleep 2; done
[ "$(vc)" = 901 ] && echo "updated to $(vc) with no taps after leaving the app" || fail "still $(vc)"
# Android closes the old copy a moment after the new version number shows, and with it an app opened in that moment
front() { adb shell dumpsys window | grep mCurrentFocus | grep -q $P; }
for i in 1 2 3; do sleep 3; adb shell am start -W -n $P/.MainActivity >/dev/null; sleep 8; front && break; echo "opened during the update, opening it again"; done; t=$(total); echo "after the update, total $t"; [ "$t" = 110 ] || { fail "scores lost in the update"; adb exec-out screencap -p > /tmp/x.png; echo "-----BEGIN lost-----"; base64 -w 200 /tmp/x.png; echo "-----END lost-----"; }
adb logcat -d | grep PowerRankUpdate | tail -8; adb logcat -d | grep -qE "Process: $P|ANR in $P" && fail "the app crashed or hung"
[ $ok = 1 ] && echo "SELF-UPDATE CHECK PASSED" || exit 1
