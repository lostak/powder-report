"""Bitches on an Android phone image, used the way people do: names, dice, a real roll, keeping, shaking, passing on, closing.
check.py walk        this build, a whole two-player game
check.py phones      this build and a second phone (the same page in a browser here) in one room over the real relay
check.py self-update test copies 900 and 901 with a throwaway key and a server on this machine: updates itself with no taps
check.py update      (after a release) the previous release updates itself to the live one, and the game survives"""
import json, os, re, subprocess, sys, time, urllib.request
from phone import Phone, adb, sh

HERE = os.path.dirname(os.path.abspath(__file__)); P = "com.lostak.bitches"
SIDES = {"4-sided": 4, "6-sided": 6, "8-sided": 8, "10-sided": 10, "12-sided": 12, "20-sided": 20, "Bitches": 6}
p = Phone(P, ".MainActivity")
vc = lambda: int((re.search(r"versionCode=(\d+)", sh("dumpsys package " + P)) or [0, 0])[1])


def boxes():
    p.look(); return [n for n in p.nodes if "EditText" in n["class"]]


def name(text):
    """Types the first player's name; returns the box as it is afterwards."""
    for _ in range(8):
        b = boxes()
        if b: break
        time.sleep(3)
    if not b: p.fail(f"no box for a name: {p.words()[:20]}"); p.finish()
    p.tap(b[0], 3); p.type(text, 2); b = boxes(); print("box says:", b and b[0]["text"]); return b and b[0]


def dice():
    """[(sides, value, kept, node)] as Android sees the dice on the table."""
    p.look(); out = []
    for n in p.nodes:
        m = re.match(r"([\w-]+) die showing (\d+)", n["text"])
        if m:
            out.append((SIDES[m[1]], int(m[2]), n))
    return out


def settle(seconds=60):
    """Waits for the dice to come to rest."""
    end = time.time() + seconds
    while time.time() < end:
        d = dice()
        if d:
            time.sleep(2); return dice()
        time.sleep(1)
    p.fail(f"the dice never came to rest. On screen: {p.words()[:30]}"); return []


def points():
    p.look(); w = p.words()
    return next((int(a) for a, b in zip(w, w[1:]) if re.fullmatch(r"\d+", a) and re.fullmatch("points?", b)), None)


def center(n): return (n["x1"] + n["x2"]) // 2, (n["y1"] + n["y2"]) // 2


def play_turn(first=False):
    """One turn; returns what it should have cost, added up here from what the dice showed."""
    cost, how, rolls = 0, ["button", "flick", "shake"], 0
    while True:
        way = how[rolls % 3] if first else "button"
        if way == "button":
            n = p.wait(r"Roll (all|the).*", 20)
            if not n: p.fail(f"no roll button: {p.words()[:30]}"); return cost
            x, y = center(n); sh(f"input swipe {x} {y} {x} {y} 700")
        elif way == "flick":
            w, h = map(int, re.findall(r"\d+", sh("wm size").splitlines()[-1])[-2:]); sh(f"input swipe {w//2} {int(h*.62)} {int(w*.55)} {int(h*.35)} 500")
        else:
            for i in range(16):
                adb("emu", "sensor", "set", "acceleration", "0:%d:%d" % ((34, -10) if i % 2 else (-28, 24))); time.sleep(0.06)
            adb("emu", "sensor", "set", "acceleration", "0:9.77:0.81")
        rolls += 1; on = settle()
        p.ok(bool(on), f"rolled by {way}: {[(s, v) for s, v, _ in on]}")
        if not on: return cost
        if rolls == 1 and first: p.shot("rolled")
        if len(on) == 1:
            cost += on[0][0] - on[0][1]; break
        # keep the best third, by touching the dice themselves
        best = sorted(on, key=lambda d: (d[0] - d[1]) / d[0])[:max(1, (len(on) + 2) // 3)] if rolls < 3 else on
        for s, v, n in best:
            x, y = center(n); sh(f"input tap {x} {y}"); time.sleep(0.25)
        time.sleep(1); cost += sum(s - v for s, v, _ in best); got = points()
        p.ok(got == cost, f"kept {[(s, v) for s, v, _ in best]}: {got} points on screen, {cost} added up here")
        if got != cost: p.shot("wrong"); return cost
        if rolls == 1 and first: p.shot("kept")
        if len(best) == len(on): break
    d = p.wait(r"Done with \d+", 10)
    p.ok(d and d["text"] == f"Done with {cost}", f"turn over: {d and d['text']}")
    if d: p.tap(d)
    return cost


def frames(what):
    m = re.search(r"Total frames rendered: (\d+).*?Janky frames: (\d+)", sh("dumpsys gfxinfo " + P), re.S); print(what, "frames", m and m.groups())


def walk():
    p.settle(); p.install(HERE + "/Bitches.apk"); p.open(12)
    p.ok(p.wait("Who.s playing", 40), "the first screen is there")
    p.ok(p.wait(".*automatic updates.*", 10), "offers to turn on automatic updates"); p.shot("setup")
    top, bottom = p.bars()
    sh(f"appops set {P} REQUEST_INSTALL_PACKAGES allow"); sh("input keyevent 3"); time.sleep(2); p.open(4)   # as after switching it on in the settings
    p.ok(not p.find(".*automatic updates.*") and not any("automatic updates" in w for w in (p.look(), p.words())[1]), "the offer is gone once it is on")
    # names, with the keyboard up
    f = name("Alex"); k = p.keyboard()
    p.ok(f and "Alex" in f["text"] and (not k or f["y2"] <= k), f"the name typed is above the keyboard ({f and f['y2']}, {k})"); p.shot("typing"); p.back(3)
    # fewer dice: the 8-dice pile, then one more 20-sided
    p.press("Quick 8"); p.ok(p.wait("8 dice", 5), "8 dice after Quick 8")
    for _ in range(3): sh("input swipe 540 1750 540 1250 400"); time.sleep(1)
    p.press("One 20-sided more"); p.ok(p.wait("9 dice|Play with 9 dice", 5), "9 dice after one more"); time.sleep(4); p.look()
    b = p.find("Play with 9 dice"); p.ok(b and bottom - 90 < b["y2"] <= bottom, f"the page fills the screen again without the keyboard and the banner ({b and b['y2']}, {bottom})"); p.shot("dice")
    p.press("Play with 9 dice", wait=3); p.press("Got it", wait=3)
    p.look(); a = p.find("Alex"); r = p.find("Roll all 9")
    p.ok(a and a["y1"] >= top, f"the name is clear of the status bar ({a and a['y1']}, {top})"); p.ok(r and r["y2"] <= bottom, f"the button is clear of the navigation bar ({r and r['y2']}, {bottom})"); p.shot("table")
    one = play_turn(True); p.ok(p.wait("Pass to Player 2", 10), "asks to pass the phone on"); p.shot("pass")
    p.press("Pass to Player 2", wait=3); p.ok(p.wait("Player 2", 10) and p.find(f"Under {one} beats Alex" if one else ".*Alex.*"), f"tells player 2 what to beat: {p.words()[:6]}")
    # closed by Android in the middle: the game is still there
    p.close(); p.open(10); p.press("Go on with the game.*", seconds=30, wait=3); p.ok(p.wait("Player 2", 10), "the game goes on after the app was closed")
    p.press("Menu"); p.ok(p.wait("Back to the game", 8), "the menu opens"); p.shot("menu"); p.back(); p.ok(p.wait("Roll all 9", 8), "Back closes the menu")
    two = play_turn(); want = "Alex wins" if one < two else "Player 2 wins" if two < one else "Alex and Player 2 tie"
    p.ok(p.wait(want, 10), f"{one} against {two}: {want}"); time.sleep(2); p.shot("over"); frames("whole game")
    p.back(3); p.ok(p.wait("Who.s playing", 10), "Back returns to the first screen"); p.back(2); p.ok(p.on_top() != P, "and Back again leaves the app")
    for l in sorted(set(re.findall(r"BitchesUpdate: .*", adb("logcat", "-d"))))[:5]: print(l)


class Guest:
    """A second phone: the same page as in the app, in a browser on this machine, over the real online relay."""
    def __init__(self):
        import tempfile, zipfile, functools, http.server, threading
        from playwright.sync_api import sync_playwright
        d = tempfile.mkdtemp(); zipfile.ZipFile(HERE + "/Bitches.apk").extractall(d, [n for n in zipfile.ZipFile(HERE + "/Bitches.apk").namelist() if n.startswith("assets/www/")])
        h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=d + "/assets/www"); h.log_message = lambda *a: None
        threading.Thread(target=http.server.ThreadingHTTPServer(("127.0.0.1", 8130), h).serve_forever, daemon=True).start()
        self.b = sync_playwright().start().chromium.launch(channel="chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        self.g = self.b.new_page(viewport={"width": 360, "height": 640}); self.g.set_default_timeout(60000)
        self.g.on("pageerror", lambda e: p.fail(f"error on the second phone: {e}"))
        # few pictures: two software-drawn 3D tables share this machine
        self.g.add_init_script("{ const q = []; window.requestAnimationFrame = f => q.push(f); setInterval(() => { const l = q.splice(0); for (const f of l) f(performance.now()) }, 33) }")
        self.g.goto("http://127.0.0.1:8130/index.html"); self.until("window.__app"); self.ev("__app.scene.draw = () => {}")

    def ev(self, js): return self.g.evaluate(js)
    def until(self, js, seconds=60):
        try: self.g.wait_for_function("() => " + js, timeout=seconds * 1000, polling=100); return True
        except Exception: return False
    def live(self): return sorted(map(tuple, self.ev("(__app.g && __app.g.turn && __app.g.turn.live || []).filter(d => !d.keep).map(d => [d.kind === 'bitch' ? 6 : +d.kind.slice(1), d.value])")))


def phones():
    """The app on this phone and a second one in a browser play a game together over the real relay."""
    p.settle(); p.install(HERE + "/Bitches.apk"); sh(f"appops set {P} REQUEST_INSTALL_PACKAGES allow"); g = Guest(); p.open(12)
    p.wait("Who.s playing", 40); p.press("Several phones", wait=3); name("Alex"); p.back(3); p.press("Start a room", wait=4)
    code = None
    for _ in range(10):
        p.look(); code = next((m[1] for w in p.words() for m in [re.fullmatch(r"(?:Room )?([B-DF-HJ-NP-TV-XZ]{5})", w)] if m), None)
        if code: break
        time.sleep(1)
    p.ok(code, f"the room has a code: {code}"); p.shot("room")
    if not code: print(p.words()); return
    g.g.click("#several"); g.g.fill('[data-n="0"]', "Gus"); g.g.fill("#code", code); g.g.click("[data-do=join]")
    p.ok(g.until("__app.open && __app.open.name === 'lobby'", 20), "the second phone is in the room"); p.ok(p.wait("Play with 2", 15), "this phone shows both players"); p.shot("lobby")
    p.press("Send the link", wait=4); p.ok(p.on_top() != P and any(code in w for w in p.words() or [n["text"] for n in p.look()]), f"the link goes to Android's own share window ({p.on_top()})"); p.shot("share"); p.back(3)
    p.press("Play with 2", wait=4); p.press("Got it", wait=3); g.until("__app.mode === 'play'"); g.ev("document.querySelector('#card [data-do=shut]') && document.querySelector('#card [data-do=shut]').click()")
    # this phone rolls, the other one watches
    n = p.wait("Roll all 15", 20); x, y = center(n); g.ev("window.films = 0, setInterval(() => { if (__app.film && __app.film.t > 0.3) window.films++ }, 50)"); sh(f"input swipe {x} {y} {x} {y} 900")
    here = settle(); p.ok(g.until("__app.phase === 'choose' && !__app.film", 30) and g.ev("films") > 5, f"the second phone saw the roll as it happened ({g.ev('films')})")
    p.ok(here and sorted((s, v) for s, v, _ in here) == g.live(), f"and the same dice: {g.live()}"); p.shot("rolled-room")
    x, y = center(max(here, key=lambda d: d[1] / d[0])[2]); sh(f"input tap {x} {y}"); p.ok(g.until("__app.g.turn.live.some(d => d.keep)", 10), "a die kept here goes to the shelf there")
    # closed by Android in the middle of the turn: back at the same table by itself
    p.close(); time.sleep(3); p.open(12); on = settle(); p.ok(on and p.wait("Alex", 5), f"opened again, back in the room: {p.words()[:8]}")
    for _ in range(40):          # keep every die by touching it, the lowest on the screen first: those kept stand on the shelf at the top
        was = len(g.live())
        if not was: break
        low = sorted(dice(), key=lambda d: -d[2]["y1"])[:max(1, was)]
        for _, _, d in low:
            n0 = len(g.live()); sh("input tap %d %d" % center(d)); time.sleep(.7)
            if len(g.live()) > n0: sh("input tap %d %d" % center(d)); time.sleep(.7)
    d = p.wait(r"Done with \d+", 10); pts = int(re.search(r"\d+", d["text"])[0]) if d else -1; p.press(r"Done with \d+", wait=3); p.ok(p.wait("Watch Gus", 10), "says that Gus is next on the other phone"); p.shot("watch"); p.press("Watch Gus", wait=2)
    p.ok(g.until("__app.room.mine() && __app.g.rows[0].points[0] === %d" % pts, 20), f"the second phone has Alex at {pts}, and it is Gus's turn"); g.ev("document.querySelector('#card [data-do=next]') && document.querySelector('#card [data-do=next]').click()"); time.sleep(1)
    # the other phone rolls, this one watches
    p.ok(p.wait("Gus is up.", 10) and not p.find("Roll all 15"), "this phone waits for Gus"); g.ev("__app.pickUp('button'); setTimeout(() => __app.letGo(), 700)"); time.sleep(1.6); p.shot("watching"); frames("watching")
    g.until("__app.phase === 'choose'"); on = settle(40); p.ok(on and sorted((s, v) for s, v, _ in on) == g.live(), f"this phone shows what Gus rolled: {g.live()}"); p.shot("gus")
    x, y = center(p.wait("Send applause", 5) or on[0][2]); sh(f"input tap {x} {y}"); p.ok(g.until("document.getElementById('bubbles').textContent.includes('👏')", 5), "a clap gets there")
    # no signal here for a while: the game goes on there, and this phone catches up
    sh("svc wifi disable; svc data disable"); p.ok(p.wait(".*No connection.*", 45), "says that the line is gone"); g.ev("{ for (const d of [...__app.g.turn.live]) if (!d.keep) __app.keep(d.id) }"); time.sleep(1); g.g.click("#roll"); g.until("__app.open && __app.open.name === 'over'"); title = g.ev("document.querySelector('#card h1').textContent")
    sh("svc wifi enable; svc data enable"); p.ok(p.wait(re.escape(title), 90), f"back on the line, and the result is here: {title}"); p.shot("over-room"); p.press("Play again", wait=4) if p.find("Play again") else None; p.ok(g.until("__app.room.S.gid === 2 && __app.mode === 'play' && !__app.g.over", 20), "plays again together")
    # a link from the web page opens the app in the room it names
    p.press("Menu"); p.press("Leave the room", wait=3); p.ok(p.wait("Who.s playing", 15), "left the room"); g.ev("document.querySelector('#menuBtn').click()"); g.ev("document.querySelector('[data-do=quit]').click()"); g.g.click("#several"); g.g.click("[data-do=host]"); g.until("__app.room && __app.room.up"); code = g.ev("__app.room.S.code")
    sh(f"am start -a android.intent.action.VIEW -d bitches://join/{code}"); time.sleep(4); p.press("Join", wait=4); p.ok(p.wait("Gus starts the game.", 20) and g.until("__app.room.S.phones.length === 2", 10), "a link opened the app and joined the room"); p.shot("joined")
    p.close(); sh(f"am start -a android.intent.action.VIEW -d bitches://join/{code}"); time.sleep(12); p.ok(p.wait("Gus starts the game.", 30), "also with the app closed before")


def start_game():
    """A game that must still be there after an update: the name typed and the pile chosen."""
    p.open(12); name("Alex"); p.back(2); p.press("Quick 8", wait=2)


def kept():
    for _ in range(4):
        p.open(8)
        if p.wait("Who.s playing|Go on with the game.*", 20): break   # Android closes the old copy a moment after an update, and with it an app opened in that moment
    p.ok(any("Alex" in w for w in p.words()) and p.find("8 dice|Play with 8 dice"), f"names and dice are kept: {p.words()[:12]}")


def allow():
    for _ in range(6):
        sh(f"appops set {P} REQUEST_INSTALL_PACKAGES allow"); time.sleep(4)
        if "REQUEST_INSTALL_PACKAGES: allow" in sh(f"appops get {P} REQUEST_INSTALL_PACKAGES"): return
    p.fail("test setup: the install permission does not stay on")


def updated(want, seconds):
    end = time.time() + seconds
    while vc() != want and time.time() < end: time.sleep(2)
    return vc() == want


def self_update():
    p.settle(); p.install(HERE + "/ci/old.apk"); allow(); start_game()
    s = subprocess.Popen([sys.executable, "-m", "http.server", "8765"], cwd=HERE + "/ci/live", stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    end = time.time() + 120
    while "BitchesUpdate: ready 901" not in adb("logcat", "-d") and time.time() < end: time.sleep(3)
    log = adb("logcat", "-d"); p.ok("check failed" in log, "the first check found no server"); p.ok("ready 901" in log, "tried again and has the new version")
    time.sleep(4); p.ok(vc() == 900, "never updates while the app is open")
    sh("input keyevent 3"); p.ok(updated(901, 60), f"updated itself after leaving, no taps: {vc()}"); time.sleep(4); kept(); s.kill()


def update():
    live = json.load(open(HERE + "/version.json"))["versionCode"]
    for enc in ("identity", "gzip"):            # GitHub keeps each of the two copies for up to 5 minutes
        for _ in range(45):
            b = urllib.request.urlopen(urllib.request.Request("https://raw.githubusercontent.com/lostak/powder-report/main/bitches-dice/version.json", headers={"Accept-Encoding": enc})).read()
            if b[:2] == b"\x1f\x8b": import gzip; b = gzip.decompress(b)
            if json.loads(b)["versionCode"] == live: break
            time.sleep(10)
    p.settle(); p.install("/tmp/old.apk"); print("installed", vc(), "want", live); start_game(); allow(); p.close(); p.open(20); sh("input keyevent 3")
    if not updated(live, 40): p.open(20); sh("input keyevent 3")
    p.ok(updated(live, 60), f"the last release updated itself to {vc()}"); time.sleep(4); kept()


{"walk": walk, "phones": phones, "self-update": self_update, "update": update}[sys.argv[1]]()
p.finish()
