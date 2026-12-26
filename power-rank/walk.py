"""Power Rank used on a real Android phone image the way a person does: a new ranking typed on the phone's keyboard, the phone
turned, dark mode, a new network and a Bluetooth keyboard while typing, Back, restart and no signal.
phone.py (the hands and eyes) is in ../android-check."""
import re, sys, time
from phone import Phone, adb, sh

g = Phone("com.lostak.powerrank", ".MainActivity")
g.settle(); g.install(sys.argv[1]); g.open(12)


def fields():
    return [n for n in g.look() if "EditText" in n["class"]]


def typing():
    return next((n for n in fields() if n["focused"]), None)


def total():
    """The grand total: the number after "Column total"."""
    w = g.look() and g.words()
    return w[w.index("Column total") + 1] if "Column total" in w else None


g.ok(g.wait("Weekend activities", 40), "opens on the example ranking"); g.shot("open")
top, nav = g.bars()
page = [n for n in g.nodes if n["text"] and n["package"] == g.p and n["y2"] > n["y1"]]
print("on screen:", g.words()[:60])
title = g.find("Weekend activities"); g.ok(title and title["y1"] >= top, "the title is below the status bar")

# ---- a new ranking, all typed: each name is readable above the keyboard while it's typed
g.press("Rankings", wait=2); g.press("New ranking", wait=3)
k = g.keyboard(); g.ok(k, "the keyboard opens by itself for a name"); at = typing()
g.ok(at and at["y2"] <= (k or 9999), f"the name box is above the keyboard ({at and at['y2']} / {k})")
go = g.find("Create"); g.ok(go and go["y2"] <= (k or 9999), f"Create too ({go and go['y2']} / {k})")
g.type("Best pizza"); g.shot("naming")

# the phone changes around it: what is typed stays
for what, do, undo in (("turned on its side", "settings put system accelerometer_rotation 0; settings put system user_rotation 1", "settings put system user_rotation 0"),
                       ("switched to dark mode", "cmd uimode night yes", "cmd uimode night no")):
    sh(do); time.sleep(5); at = typing(); g.shot(what.split()[-1])
    g.ok(at and at["text"] == "Best pizza", f"a name being typed is kept when the phone is {what} ({at and at['text']})")
    sh(undo); time.sleep(5)
g.look(); g.shot("light-again")
g.press("Create", wait=3); g.ok(g.wait("Best pizza", 8), "the new ranking opens")

for add, names in ((r"\+ Item", ("Marco", "Lena")), (r"\+ Aspect", ("Taste", "Price"))):
    g.press(add, wait=3)
    for n in names:
        g.type(n); sh("input keyevent 66"); time.sleep(2)      # the keyboard's tick adds it and asks for the next
    g.press("Done", wait=2)
g.look(); print("names:", g.words()); g.shot("names")
g.ok(all(g.find(n + ".*") or g.find(".*" + n) for n in ("Marco", "Lena", "Taste", "Price")), "two items and two aspects are there")

# ---- scores with the keyboard: Next goes on to the next box
b = [n for n in fields() if n["y2"] > n["y1"]]
if g.ok(len(b) == 4, f"four score boxes ({len(b)})"):
    g.tap(b[0], 3)
    for s in ("9", "4", "7", "8"):
        g.type(s, .5); k = g.keyboard(); at = typing()
        g.ok(at and s in at["text"] and (not k or at["y2"] <= k), f"{s} can be read above the keyboard ({at and at['y2']} / {k})")
        sh("input keyevent 66"); time.sleep(1)
g.shot("scores")
if g.keyboard():
    g.back()
g.ok(total() == "28", f"the grand total is 9 + 4 + 7 + 8 = 28 ({total()})")
g.ok(g.find("1st Lena, 15"), "Lena leads with 15")
g.press("Standings", wait=2); g.look(); print("standings:", g.words()); g.shot("standings")
g.ok(all(g.find(x) for x in ("1Lena15", "2Marco13", "1Marco9", "2Lena7", "1Lena8", "2Marco4")), "the standings: overall, by taste, by price")
g.back(2); g.ok(total() == "28", "Back goes from Standings to the scores, not out of the app")

# ---- closed, opened with no signal, and a change of network while open
sh("svc wifi disable; svc data disable"); time.sleep(3); g.close(); g.open(8)
g.ok(g.wait("Best pizza", 20) and total() == "28", f"kept after a restart, with no signal ({total()})")
g.press("Best pizza", wait=3); g.type("X", 1); was = typing()
sh("svc wifi enable; svc data enable"); time.sleep(8); now = typing()
g.ok(was and now and was["text"] == now["text"], f"a new network leaves the box alone ({was and was['text']} / {now and now['text']})")
g.back(2)
if g.find("Cancel") and g.look() and g.find("Cancel"):
    g.back(2)
g.look(); g.ok(g.on_top() == g.p and g.find("Best pizza"), "Back closes the box, not the app, and the name is unchanged")
g.back(2); g.ok(g.on_top() != g.p, "Back on the scores leaves the app")
g.ok("Uncaught" not in adb("logcat", "-d"), "the page reports no errors")
g.finish()
