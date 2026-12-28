"""The published apps on phones that are hard to fit on: a small one, the biggest letters, the biggest display size, three buttons at the bottom,
turned on its side. python3 tight.py GolfGPS.apk PowerRank.apk
Every screen: nothing outside it, nothing under the bars, no two things to tap on top of each other. Its picture is in the log."""
import re, sys, threading, time
from phone import Phone, adb, sh

golf, rank = Phone("com.lostak.golfgps", ".MainActivity"), Phone("com.lostak.powerrank", ".MainActivity")
KINDS = {                                 # screen, dots per inch, letters, on its side
    "small": ("720x1280", 320, 1.3, 0),
    "biggest letters": ("1080x2400", 420, 2.0, 0),
    "biggest display": ("1080x2400", 540, 1.3, 0),
    "on its side": ("1080x2400", 420, 1.0, 1),
}


def gps():
    while True:
        try:
            adb("emu", "geo", "fix", "-104.9555", "39.7505")
        except Exception:
            pass
        time.sleep(2)


def whole(g, name, wide=False, panel=False):
    """What Android says of this screen: all of it is there and nothing covers anything. wide: a table that is meant to be swept sideways;
    panel: lies over another page, whose things Android still names."""
    g.look(); g.shot(name); top, nav = g.bars(); w, h = map(int, re.search(r"cur=(\d+)x(\d+)", sh("dumpsys window displays")).groups())
    mine = [n for n in g.nodes if n["package"] == g.p and n["text"] and "WebView" not in n["class"] and n["y2"] > n["y1"] and n["x2"] > n["x1"]]
    # (Android ends a thing that is cut off exactly at the edge of the screen)
    out = [n["text"][:30] for n in mine if n["x1"] < 0 or n["x2"] >= w and n["x1"] > 0]
    g.ok(mine and (wide or not out), f"{name}: nothing runs off the side {out[:6]}")
    under = [n["text"][:30] for n in mine if n["y1"] < top - 1 and n["y2"] > 2 or n["y1"] < nav < n["y2"] - 3]
    g.ok(not under, f"{name}: nothing under the bars {under[:6]}")
    b = [n for n in mine if re.search(r"Button$|EditText$", n["class"])]
    over = [(p["text"][:20], q["text"][:20]) for i, p in enumerate(b) for q in b[i + 1:]
            if min(p["x2"], q["x2"]) - max(p["x1"], q["x1"]) > 6 and min(p["y2"], q["y2"]) - max(p["y1"], q["y1"]) > 6
            and not (p["x1"] <= q["x1"] and p["x2"] >= q["x2"] and p["y1"] <= q["y1"] and p["y2"] >= q["y2"])]
    g.ok(panel or not over, f"{name}: no button on top of another {over[:4]}")
    print(name, "holds:", g.words()[:50])


golf.settle(); golf.install(sys.argv[1]); rank.install(sys.argv[2])
sh("cmd overlay enable com.android.internal.systemui.navbar.threebutton")
for p in ("FINE", "COARSE"):
    sh(f"pm grant {golf.p} android.permission.ACCESS_{p}_LOCATION")
threading.Thread(target=gps, daemon=True).start()
sh("settings put system accelerometer_rotation 0")

for kind, (size, dpi, letters, side) in KINDS.items():
    print("=====", kind); golf.close(); rank.close()
    sh(f"wm size {size}"); sh(f"wm density {dpi}"); sh(f"settings put system font_scale {letters}"); sh(f"settings put system user_rotation {side}"); time.sleep(8); golf.settle()

    golf.open(10); golf.ok(golf.wait(r"Hole \d+", 40), f"golf {kind}: a hole is on screen")
    for _ in range(12):
        golf.look()
        if golf.find("Front") and not golf.find("Getting GPS…") and golf.find(r"\d{2,3}"):
            break
        time.sleep(4)
    whole(golf, f"golf {kind}")
    n = golf.find(r".{3,} ▾")
    if golf.ok(n, f"golf {kind}: the course's name can be tapped"):
        golf.tap(n, 4); whole(golf, f"golf courses {kind}", panel=True); golf.back(3)
    golf.close()

    rank.open(10); rank.ok(rank.wait("Weekend activities", 40), f"rank {kind}: opens"); whole(rank, f"rank {kind}", wide=True)
    for page in ("Rankings", "Standings"):
        if rank.press(page, wait=3):
            whole(rank, f"rank {page} {kind}", wide=page == "Rankings", panel=page == "Rankings"); rank.back(2)
    rank.close()

for c in ("wm size reset", "wm density reset", "settings put system font_scale 1.0", "settings put system user_rotation 0"):
    sh(c)
rank.failed += golf.failed
rank.finish()
