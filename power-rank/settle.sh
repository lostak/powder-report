# A freshly booted emulator is busy, and its home screen can stop responding and put a dialog over the app.
# Wait for it to calm down and keep system dialogs away; the checks read crashes and hangs of the app from the log.
adb shell settings put global hide_error_dialogs 1
for i in $(seq 1 25); do l=$(adb shell cat /proc/loadavg | cut -d' ' -f1); awk -v l="${l:-9}" 'BEGIN{exit !(l < 3)}' && break; sleep 4; done; echo "load $l"
# The setting only stops new dialogs. One that is already up takes every tap and hides the app, so its owner goes.
for i in 1 2 3; do
  who=$(adb shell dumpsys window | grep -oE 'mCurrentFocus=.*Application Not Responding: [a-zA-Z0-9._]+' | grep -oE '[^ ]+$'); [ -n "$who" ] || break
  echo "$who is not responding, stopping it"; [ "$who" = com.lostak.powerrank ] && break; adb shell am force-stop "$who"; sleep 3
done
