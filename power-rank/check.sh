#!/usr/bin/env bash
# Install PowerRank.apk on an emulator phone, open it, type a score, and fail on a crash or on content under the bars.
set -uo pipefail
P=com.lostak.powerrank; ok=1; cd "$(dirname "$0")"
fail() { echo "FAIL: $1"; ok=0; }
shot() { adb exec-out screencap -p > /tmp/$1.png; echo "-----BEGIN $1-----"; base64 -w 200 /tmp/$1.png; echo "-----END $1-----"; }
dump() { for i in 1 2 3 4 5; do adb shell rm -f /sdcard/u.xml; adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb exec-out cat /sdcard/u.xml > /tmp/u.xml; grep -qE "$1" /tmp/u.xml && return 0; sleep 4; done; return 1; }
at() { python3 - "$1" <<'PY'
import re,sys
x=open('/tmp/u.xml').read()
for n in re.findall(r'<node [^>]*>',x):
    if re.search(r'(text|content-desc|hint)="('+sys.argv[1]+')',n):
        a=list(map(int,re.findall(r'\d+',re.search(r'bounds="([^"]*)"',n)[1])));print((a[0]+a[2])//2,(a[1]+a[3])//2,a[1]);break
PY
}
. ./settle.sh
adb install -r PowerRank.apk || exit 1
adb logcat -c; adb shell am start -W -n $P/.MainActivity; sleep 12
dump 'text="117"' || fail "the grid never appeared"
grep -q 'automatic updates' /tmp/u.xml || fail "no automatic updates banner"
read -r x y top < <(at 'Weekend activities|Rename this'); echo "title top ${top:-none}px"; bar=$(adb shell dumpsys window | grep -oE 'statusBars[^]]*frame=\[[^]]*\]\[[0-9]+,[0-9]+' | grep -oE '[0-9]+$' | head -1); echo "status bar ${bar:-?}px"
[ "${top:-0}" -ge "${bar:-60}" ] || fail "title is under the status bar"
python3 - <<'PY'
import re
print([(m[1] or m[2]) for m in re.finditer(r'text="([^"]*)"[^>]*?content-desc="([^"]*)"',open('/tmp/u.xml').read()) if m[1] or m[2]])
PY
shot open
read -r x y _ < <(at '10"'); if [ -n "${x:-}" ]; then
  adb shell input tap $x $y; sleep 3; adb shell input text 3; sleep 2; shot typing
  dump 'text="110"' || fail "total did not follow the typed score"
  if grep -q 'automatic updates' /tmp/u.xml; then fail "the banner covers scores while typing"; fi
else fail "no score box found"; fi
adb shell input keyevent 4; sleep 1
adb shell am force-stop $P; adb shell am start -W -n $P/.MainActivity; sleep 6; dump 'text="110"' || fail "scores were not kept"
read -r x y _ < <(at 'Group'); adb shell input tap ${x:-0} ${y:-0}; sleep 2; dump 'text="226"' || fail "group total is not 226 (110 + 116)"; shot group
press() { dump "\"$1\"" || fail "no $1 on screen"; read -r x y _ < <(at "$1\""); adb shell input tap ${x:-0} ${y:-0}; sleep 2; }
press Scores; press 'Remove person'; press 'Alex *16 scores'; shot confirm; press Remove; dump 'Alex removed' || fail "no Undo offered"; press Group; dump 'text="110"' || fail "group total is not 110 after removing Alex"
grep -q 'text="226"' /tmp/u.xml && fail "Alex's scores are still counted"; shot removed
# Share hands the standings to Android's own share sheet, and Back returns to them
for i in 1 2 3; do adb shell input swipe 540 1700 540 500 300; sleep 1; done
press 'Share these standings'; sleep 3; shot share
adb shell dumpsys activity activities | grep -E 'ResumedActivity' | head -2 | tee /tmp/top.txt; grep -qiE 'chooser|resolver' /tmp/top.txt || fail "no share sheet opened"
dump 'Weekend activities' && dump 'Bowling \(32\)|Bowling' || fail "the share sheet does not show the standings"
adb shell input keyevent 4; sleep 2; dump 'Share these standings' || fail "Back did not return to the standings"
adb shell cmd uimode night yes; sleep 5; shot dark
adb logcat -d | grep -E 'FATAL EXCEPTION|Process: com.lostak|VerifyError|PowerRankUpdate' | head
adb logcat -d | grep -A12 'FATAL EXCEPTION' | grep -A12 $P | head -20
adb logcat -d | grep -qE "Process: $P|ANR in $P" && fail "the app crashed or hung"
[ $ok = 1 ] && echo "PHONE CHECK PASSED" || exit 1
