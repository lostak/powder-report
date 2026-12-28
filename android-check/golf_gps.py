"""Golf GPS on a real Android phone image: python3 golf_gps.py GolfGPS.apk"""
import re, sys, threading, time
from phone import Phone, adb, sh

here = [39.7505, -104.9555]            # a public course in Denver; the phone believes it stands there


def gps():
    while True:
        try:
            adb("emu", "geo", "fix", str(here[1]), str(here[0]))
        except Exception:
            pass
        time.sleep(2)


g = Phone("com.lostak.golfgps", ".MainActivity")
g.settle()
g.install(sys.argv[1])
threading.Thread(target=gps, daemon=True).start()
g.open()

# Android asks for the location once; the app asks nothing else
n = g.wait(r"While using the app|Allow only while using the app", 30)
if g.ok(n, "Android asks for the location"):
    g.shot("permission"); g.tap(n, 6)
g.ok(g.on_top() == g.p, f"the app is in front ({g.on_top()})")
hole = g.wait(r"Hole \d+", 40)
g.ok(hole, "the hole is on screen")


def yards():
    """Front, Center, Back as the numbers beside those words."""
    w = [x for x in g.words()]
    return [w[w.index(k) + 1] for k in ("Front", "Center", "Back") if k in w[:-1]]


for _ in range(20):                    # GPS, then the course and its holes from the map server
    g.look()
    if re.fullmatch(r"\d{1,5}", (yards() or ["", ""])[1]):
        break
    time.sleep(4)
print("yards:", yards())
name = g.find(r"[^▾]{3,} ▾")
print("on screen:", g.words()[:40])
g.ok(not g.find("Getting GPS…"), "the phone's GPS reaches the app")
found = g.ok(all(re.fullmatch(r"\d{1,5}", y) for y in yards()), f"yards to the front, center and back of the green {yards()}")
print("course:", name and name["text"])
g.shot("open")

top, nav = g.bars(); print("bars", top, nav)
page = [n for n in g.nodes if n["text"] and n["package"] == g.p]
g.ok(page and min(n["y1"] for n in page) >= top, "nothing under the status bar")
g.ok(page and max(n["y2"] for n in page if n["y1"] < nav) <= nav + 2, "nothing cut by the navigation bar")

# a score, kept when Android closes the app
for _ in range(4):
    g.press(r"\+", 0, wait=.5)
g.press(r"\+", 1, wait=1)
g.ok(g.wait("4", 8) and g.find("1"), "4 strokes and 1 putt are on the card")
g.press("›"); g.ok(g.wait("Hole 2", 8), "the next hole")
g.close(); g.open(6)
g.ok(g.wait("Hole 2", 30), "the hole is kept after a restart")
g.press("‹"); g.ok(g.wait("Hole 1", 8) and g.find("4"), "the score is kept after a restart")

# the course panel: typing must not hide what is typed, and Back closes the keyboard, then the panel, not the app
g.press(r"[^▾]{3,} ▾", wait=3)
box = next((n for n in g.look() if "EditText" in n["class"]), None)
if g.ok(box, "the search box is there"):
    g.tap(box, 3); k = g.keyboard(); print("keyboard", k)
    g.ok(k, "the keyboard opens")
    g.type("Wellshire Denver"); g.shot("search")
    g.look(); box = next((n for n in g.nodes if "EditText" in n["class"] and n["focused"]), None)
    g.ok(box and "Wellshire Denver" in box["text"] and box["y2"] <= (k or 9999), "what is typed can be read above the keyboard")
    sh("input keyevent 66"); time.sleep(8); g.look(); g.shot("results"); print("results:", g.words()[:30])
    if g.keyboard():
        g.back()
g.look(); g.ok(g.find("Choose a course"), "the panel is still open")
ver = next((w for w in g.words() if re.search(r"\d+\.\d+\.\d+|[Uu]pdate", w)), None)
print("version line:", ver)

# the handicap panel: its boxes are lower, where a keyboard covers them
g.press("Handicap", wait=3)
boxes = [n for n in g.look() if "EditText" in n["class"]]
g.ok(len(boxes) >= 4, f"rating, slope, par and score boxes ({len(boxes)})")
for i, said in enumerate(["70.1", "125", None, "85"]):
    if said is None or i >= len(boxes):
        continue
    g.look(); at = [n for n in g.nodes if "EditText" in n["class"]][i]
    g.tap(at, 2); sh("input keyevent --longpress 67 67 67 67 67"); g.type(said); k = g.keyboard()
    g.look(); at = next((n for n in g.nodes if "EditText" in n["class"] and n["focused"]), None)
    g.ok(at and said in at["text"], f"box {i + 1} takes {said} ({at and at['text']})")
    g.ok(at and (not k or at["y2"] <= k), f"box {i + 1} is above the keyboard ({at and at['y2']} / {k})")
g.shot("handicap")
if g.keyboard():
    g.back()
g.press("Save round", wait=3); g.look(); g.shot("saved")
g.ok(any(re.search(r"85 on 70\.1/125", w) for w in g.words()), "the round is saved with its score, rating and slope")
g.ok(any("13.5" == w for w in g.words()), "its differential is 113 / 125 x (85 - 70.1) = 13.5")
g.back(); g.look()
g.ok(g.on_top() == g.p and not g.find("Save round") and g.find(r"Hole \d+"), "Back closes the panel and shows the hole, not the home screen")

# no signal: closed, opened again without any network
sh("svc wifi disable"); sh("svc data disable"); time.sleep(4)
g.close(); g.open(8)
g.ok(g.wait(r"Hole \d+", 30), "opens with no signal")
time.sleep(4); g.look(); print("no signal:", g.words()[:40]); g.shot("nosignal")
if found:
    g.ok(all(re.fullmatch(r"\d{1,5}", y) for y in yards()), f"the same yards with no signal {yards()}")
sh("svc wifi enable"); sh("svc data enable")

# a place with an 18 and a par 3 course (Kennedy, Denver): the first tee you stand on says which one is played
ONE, PAR3 = [39.653138, -104.866507], [39.652122, -104.867652]
time.sleep(12); here[:] = ONE; time.sleep(10)
g.press(r"[^▾]{3,} ▾", wait=3); g.press("Courses near me", wait=12); g.look(); print("near:", g.words()[:20])
if g.ok(g.wait(r"Kennedy.*", 40), "Kennedy is in the list of courses near me"):
    g.press(r"Kennedy 18.*", wait=8)  # three outlines side by side there: the one that is tapped has to be the one that is played
    g.ok(g.wait(r"Playing .*Course A.*|Course A", 40), "on the first tee of the 18, the 18 is played"); print(g.words()[:25]); g.shot("kennedy18")
    here[:] = PAR3
    g.ok(g.wait(r"Playing Par3", 40), "on the par 3 course's first tee, that course comes up by itself, with Undo"); g.shot("kennedy3")
    y = yards(); print("par 3, hole 1:", y)
    g.press(r"Undo", wait=3); g.look()
    g.ok(not g.find(r"Playing Par3"), "Undo puts the 18 back"); time.sleep(6); g.look()
    g.ok(any("Course A" in w for w in g.words()), "and it stays the 18")
g.back(); time.sleep(1)
g.ok(g.on_top() != g.p, "Back on the hole leaves the app")
g.finish()
