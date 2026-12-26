"""Uses an app on an Android phone (the emulator) the way a person does: looks at the screen, taps, types, goes back.
Every check reads what Android itself says is on screen, so it covers what a browser page can't: permissions, the bars,
the keyboard, the Back button, no signal, and the app being closed and opened again."""
import base64, io, re, subprocess, sys, time
from PIL import Image


def adb(*a, out=False, t=60):
    r = subprocess.run(["adb", *a], capture_output=True, timeout=t)
    return r.stdout if out else r.stdout.decode("utf-8", "replace")


def sh(cmd, t=60):
    return adb("shell", cmd, t=t)


class Phone:
    def __init__(self, package, activity):
        self.p, self.a, self.failed, self.nodes = package, activity, [], []

    # ---- getting ready: a freshly booted emulator is busy, and its home screen can put a "not responding" box over the app
    def settle(self):
        sh("settings put global hide_error_dialogs 1")
        for _ in range(25):
            if float((sh("cat /proc/loadavg").split() or ["9"])[0]) < 3:
                break
            time.sleep(4)
        for _ in range(3):
            who = re.search(r"mCurrentFocus=.*Application Not Responding: ([\w.]+)", sh("dumpsys window"))
            if not who or who[1] == self.p:
                break
            sh("am force-stop " + who[1]); time.sleep(3)

    def install(self, apk):
        got = adb("install", "-r", apk, t=180)
        if "Success" not in got:
            sys.exit("FAIL: the app does not install: " + got)
        adb("logcat", "-c")

    def open(self, wait=8):
        print(sh(f"am start -W -n {self.p}/{self.a}").strip().splitlines()[-3:]); time.sleep(wait)

    def close(self):
        sh("am force-stop " + self.p); time.sleep(1)

    # ---- looking
    def look(self):
        for _ in range(4):
            sh("rm -f /sdcard/u.xml"); sh("uiautomator dump /sdcard/u.xml")
            x = adb("exec-out", "cat", "/sdcard/u.xml")
            if "<node" in x:
                break
            time.sleep(2)
        self.nodes = []
        for n in re.findall(r"<node [^>]*>", x):
            g = dict(re.findall(r'([\w-]+)="([^"]*)"', n))
            b = list(map(int, re.findall(r"-?\d+", g.get("bounds", "")))) or [0, 0, 0, 0]
            self.nodes.append({"text": g.get("text") or g.get("content-desc") or g.get("hint") or "", "id": g.get("resource-id", ""), "class": g.get("class", ""),
                               "focused": g.get("focused") == "true", "package": g.get("package", ""), "x1": b[0], "y1": b[1], "x2": b[2], "y2": b[3]})
        return self.nodes

    def words(self):
        return [n["text"] for n in self.nodes if n["text"]]

    def find(self, pattern, nth=0, cls=""):
        hit = [n for n in self.nodes if re.fullmatch(pattern, n["text"], re.S) and cls in n["class"] and n["x2"] > n["x1"]]
        return hit[nth] if len(hit) > nth else None

    def wait(self, pattern, seconds=30, nth=0, cls=""):
        end = time.time() + seconds
        while True:
            self.look()
            n = self.find(pattern, nth, cls)
            if n or time.time() > end:
                return n
            time.sleep(1.5)

    # ---- doing
    def tap(self, n, wait=1.5):
        sh(f"input tap {(n['x1'] + n['x2']) // 2} {(n['y1'] + n['y2']) // 2}"); time.sleep(wait)

    def press(self, pattern, nth=0, seconds=15, wait=1.5):
        n = self.wait(pattern, seconds, nth)
        if n:
            self.tap(n, wait)
        else:
            self.fail(f'nothing called "{pattern}" to tap. On screen: {self.words()[:40]}')
        return n

    def type(self, text, wait=1):
        sh("input text " + text.replace(" ", "%s")); time.sleep(wait)

    def back(self, wait=1.5):
        sh("input keyevent 4"); time.sleep(wait)

    # ---- what Android says
    def bars(self):
        """(bottom of the status bar, top of the navigation bar), in pixels."""
        w = sh("dumpsys window")
        size = list(map(int, re.search(r"(\d+)x(\d+)", sh("wm size").strip().splitlines()[-1]).groups()))
        top = [int(m[1]) for m in re.finditer(r"type=statusBars[^\n]*?frame=\[\d+,\d+\]\[\d+,(\d+)\]", w)]
        nav = [int(m[1]) for m in re.finditer(r"type=navigationBars[^\n]*?frame=\[\d+,(\d+)\]\[\d+,\d+\]", w)]
        return max(top or [0]), min([y for y in nav if y > size[1] // 2] or [size[1]])

    def keyboard(self):
        """Top of the keyboard, or None when it is closed."""
        m = re.search(r"type=ime[^\n]*?frame=\[\d+,(\d+)\]\[\d+,(\d+)\][^\n]*?visible=true", sh("dumpsys window"))
        return int(m[1]) if m and int(m[2]) > int(m[1]) else None

    def on_top(self):
        m = re.search(r"mCurrentFocus=.*? ([\w.]+)/", sh("dumpsys window"))
        return m[1] if m else ""

    # ---- saying
    def ok(self, right, what):
        print(("ok: " if right else "FAIL: ") + what, flush=True)
        if not right:
            self.failed.append(what)
        return bool(right)

    def fail(self, what):
        return self.ok(False, what)

    def shot(self, name):
        """A picture in the log, small enough to read it back from there."""
        png = adb("exec-out", "screencap", "-p", out=True)
        im = Image.open(io.BytesIO(png)).convert("RGB")
        jpg = io.BytesIO(); im.resize((im.width // 2, im.height // 2)).save(jpg, "JPEG", quality=80)
        print(f"-----BEGIN {name}-----\n{base64.encodebytes(jpg.getvalue()).decode()}-----END {name}-----", flush=True)

    def finish(self):
        log = adb("logcat", "-d")
        for l in dict.fromkeys(re.sub(r"^.*?chromium\s*: ", "", x)[:300] for x in log.splitlines() if "CONSOLE" in x):
            print("page said:", l)            # a refused or failed request of the page shows here
        self.ok(not re.search(rf"Process: {re.escape(self.p)}|ANR in {re.escape(self.p)}", log), "no crash and no hang")
        for l in re.findall(rf"FATAL EXCEPTION.*(?:\n.*){{0,14}}", log)[:2]:
            print(l)
        print("PHONE CHECK PASSED" if not self.failed else "NOT PASSED:\n- " + "\n- ".join(self.failed))
        sys.exit(1 if self.failed else 0)
