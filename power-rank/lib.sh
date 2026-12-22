# Reading and typing on the test phone, shared by the checks.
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
  adb shell input tap $x $y; sleep 3; adb shell input text 3; sleep 1; }
look() { adb shell rm -f /sdcard/u.xml; D=$(adb shell uiautomator dump /sdcard/u.xml 2>&1); adb exec-out cat /sdcard/u.xml > /tmp/u.xml; }
