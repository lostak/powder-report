// My Life for Windows: the same My Life screens, backed by Google Calendar directly.
// Desktop extras: tray icon, native notifications for new alerts, start with Windows.
const { app, BrowserWindow, ipcMain, shell, Tray, Menu, Notification, safeStorage, nativeImage, clipboard, powerMonitor } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { Calendar } = require("./calendar");
const menus = require("./menus");

// Self-updates (selfupdate.js, same file as Roost's): the installed app checks the public release feed, downloads new
// versions in the background (only the changed blocks) and installs them silently, then starts again (still in the tray
// if it was hidden). The first check waits a few minutes after Windows sign-in.
const selfupdate = require("./selfupdate");
const lite = require("./lite");
const glance = require("./glance");
const { care, uncovered } = require("./care");
const { liveFlights } = require("./liveflights");
let updateReady = null, updater = null;
function setupUpdates() {
  if (!app.isPackaged) return;
  let autoUpdater; try { ({ autoUpdater } = require("electron-updater")); } catch { return; }
  updater = selfupdate.setup({
    autoUpdater, dataDir: dataDir(), startedHidden,
    isWindowHidden: () => !win || !win.isVisible(),
    onReady: (v) => { updateReady = v; refreshTrayMenu(); setJumpList(); },
    notify: (v, install) => {
      const n = new Notification({ title: "My Life updated", body: `Version ${v} is ready. Click to restart now, or it installs next time My Life starts.`, icon: path.join(__dirname, "build", "icon.png") });
      n.on("click", install); n.show();
    },
    markQuitting: () => { quitting = true; },
    log: (t) => console.log(t),
  });
  app.on("browser-window-focus", () => { if (!updateReady) updater.onFocus(); });
}
const installUpdate = () => { if (updater) updater.install(); else { quitting = true; require("electron-updater").autoUpdater.quitAndInstall(true, true); } };

// Windows taskbar/notification identity. The installed app uses a fresh id (the old "com.lostak.mylife" got tied to a
// pinned bare-Electron icon by an early npm-start copy); npm-start copies use a separate dev id so they never collide.
const APP_ID = app.isPackaged ? "com.lostak.mylife.desktop" : "com.lostak.mylife.dev";
app.setAppUserModelId(APP_ID); // must match the installer's shortcuts (build.appId) for notifications
uncovered(app); // the window is drawn though Windows thinks it is covered (care.js)
if (!app.requestSingleInstanceLock()) app.quit();

const dataDir = () => app.getPath("userData");
// Started with Windows (--hidden), or coming back from a silent update of a hidden copy: stay in the tray.
let startedHidden = false;
// Lite mode (lite.js): auto on every PC but the desktop hub; the tray menu can force it.
const liteOn = () => lite.decide(state.get().lite || "auto", lite.isHubPC());
const cfgPath = () => path.join(dataDir(), "config.bin");
const statePath = () => path.join(dataDir(), "state.json");

// Credentials and the refresh token are encrypted with Windows DPAPI via safeStorage.
const store = {
  get() {
    try {
      const raw = fs.readFileSync(cfgPath());
      return JSON.parse(safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString());
    } catch { return {}; }
  },
  set(obj) {
    const s = JSON.stringify(obj);
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.writeFileSync(cfgPath(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(s) : s);
  },
};
const state = {
  get() { try { return JSON.parse(fs.readFileSync(statePath(), "utf8")); } catch { return { notify: true, seen: [] }; } },
  set(s) { fs.mkdirSync(dataDir(), { recursive: true }); fs.writeFileSync(statePath(), JSON.stringify(s)); },
};

// Lite: no separate graphics process (lite.js lowMemory); decided at start, before the app is ready.
if (liteOn()) lite.lowMemory(app);

const cal = new Calendar(store, (u) => shell.openExternal(u));
// Online or not, told to the page (preload.js puts it where the page asks: navigator.onLine).
const net = require("./ownnet").watch({ change: (on) => { if (win && !win.isDestroyed()) win.webContents.send("net", on); } });
ipcMain.on("net:now", (e) => { e.returnValue = net.on; });
let win = null, tray = null, quitting = false;
let winCare = null; // care.js: the window never stays black
// Only trouble with the window is written here, so the file stays small; past 200 KB it begins anew.
const careLog = (t) => { try { const f = path.join(dataDir(), "care.log"); const big = fs.existsSync(f) && fs.statSync(f).size > 2e5; fs[big ? "writeFileSync" : "appendFileSync"](f, `${new Date().toISOString()} ${t}\n`); } catch {} };

function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 880, minWidth: 380, minHeight: 560, backgroundColor: "#0b1220", title: "My Life", autoHideMenuBar: true,
    ...(startedHidden && !win ? { show: false } : {}),
    icon: path.join(__dirname, "build", process.platform === "win32" ? "icon.ico" : "icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // Taskbar identity: a pinned icon relaunches My Life (not bare Electron) and shows the My Life icon,
  // even when this copy was started with "npm start".
  if (process.platform === "win32") {
    const ico = app.isPackaged ? process.execPath : path.join(__dirname, "build", "icon.ico");
    const cmd = app.isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${path.resolve(__dirname)}"`;
    try { win.setAppDetails({ appId: APP_ID, appIconPath: ico, appIconIndex: 0, relaunchCommand: cmd, relaunchDisplayName: "My Life" }); } catch {}
  }
  const w = win; winCare = care(w, { load: () => w.loadFile(pageFile()), log: careLog });
  loadPage();
  win.webContents.on("dom-ready", () => {
    if (!liteOn()) return;
    win.webContents.insertCSS(lite.CSS).catch(() => {});
    win.webContents.executeJavaScript(lite.RAF_SCRIPT).catch(() => {});
  });
  win.on("closed", () => { win = null; winCare = null; });
  win.webContents.on("did-finish-load", () => { if (pendingOpen) { const w = pendingOpen; pendingOpen = null; setTimeout(() => win.webContents.send("open", w), 1500); } });
  // closing the window quits the app (no hiding in the tray)
  // links inside the page open in the real browser
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith("file:")) { e.preventDefault(); shell.openExternal(url); } });
  // right-click: Cut / Copy / Paste / Select all on a text box or selected text (Electron shows no menu of its own)
  menus.attachContextMenu(win, { Menu, clipboard });
}
// the window's (hidden) menu: Edit keys for every text box, View → Refresh (the page's own data refresh)
function buildAppMenu() { menus.setAppMenu(() => win, { Menu }); }
// Taskbar right-click shortcuts (Windows jump list). Each relaunches with --open=<screen>.
function setJumpList() {
  if (process.platform !== "win32") return;
  const exe = process.execPath, base = app.isPackaged ? [] : [path.resolve(__dirname)];
  const icon = app.isPackaged ? exe : path.join(__dirname, "build", "icon.ico");
  const task = (title, what, description) => ({ program: exe, arguments: [...base, `--open=${what}`].map(a => `"${a}"`).join(" "), iconPath: icon, iconIndex: 0, title, description });
  app.setUserTasks([
    // also here, not only in the tray: the taskbar right-click is where Bradley looks (Nov 17)
    ...(updateReady ? [task(`Restart to update (v${updateReady})`, "update", "Install the new version and reopen My Life")] : []),
    task("Start ski workout", "ski", "Open tonight's workout with the timer"),
    task("Start pool session", "pool", "Open today's pool focus and counters"),
    task("Tonight's betting lesson", "bet", "Open tonight's lesson"),
    task("Today", "today", "Open the Today screen"),
  ]);
}
let pendingOpen = null;
const openArg = (argv) => (argv.find(a => a.startsWith("--open=")) || "").slice(7) || null;
function openScreen(what) {
  if (!what) return;
  if (what === "update") {
    if (updateReady) installUpdate(); else show();
    return;
  }
  show();
  if (!win.webContents.isLoading() && !pendingFresh) win.webContents.send("open", what); else pendingOpen = what;
}

const pageFile = () => path.join(__dirname, "renderer", cal.signedIn ? "index.html" : "setup.html");
function loadPage() { if (winCare) winCare.go(); }
let pendingFresh = false;   // the window was just made: "open" waits for its page
function show() { if (!win) { createWindow(); pendingFresh = true; win.webContents.once("did-finish-load", () => { pendingFresh = false; }); } win.show(); win.focus(); }

function buildTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, "build", "tray.png")));
  tray.setToolTip("My Life");
  tray.on("click", show);
  refreshTrayMenu();
}
// Up next (glance.js): the tooltip and the top of the menu say what's next today, from the calendar the tray reads
// every 15 minutes; both move on every minute. A row opens My Life on its card.
let glanceEvents = [], glanceFly = [], glanceKey = "";   // glanceFly: Google's own flight events, whose times are the real ones
function refreshGlance(force = false) {
  if (!tray) return;
  const list = glance.upNext(liveFlights(glanceEvents, glanceFly));
  tray.setToolTip(glance.tip(list));
  const key = JSON.stringify(glance.menuItems(list, () => {}).map(i => i.label));
  if (force || key !== glanceKey) { glanceKey = key; refreshTrayMenu(); }
}
function refreshTrayMenu() {
  if (!tray) return;
  const s = state.get();
  tray.setContextMenu(Menu.buildFromTemplate([
    ...glance.menuItems(glance.upNext(liveFlights(glanceEvents, glanceFly)), openScreen),
    { type: "separator" },
    { label: "Open My Life", click: show },
    { type: "separator" },
    { label: "Alert notifications", type: "checkbox", checked: s.notify !== false, click: (i) => { state.set({ ...state.get(), notify: i.checked }); } },
    { label: "Start with Windows", type: "checkbox", checked: app.getLoginItemSettings().openAtLogin, click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked, args: ["--hidden"] }) },
    { label: "Sign out of Google", enabled: cal.signedIn, click: () => { cal.signOut(); loadPage(); refreshTrayMenu(); } },
    { type: "separator" },
    { label: "Lite mode (this PC)", submenu: lite.CHOICES.map((c) => ({ label: { auto: `Auto (${lite.isHubPC() ? "off: this is the desktop hub" : "on: not the desktop hub"})`, on: "On", off: "Off" }[c], type: "radio", checked: (s.lite || "auto") === c, click: () => { state.set({ ...state.get(), lite: c }); refreshTrayMenu(); if (win) win.reload(); } })) },
    { type: "separator" },
    ...(updateReady ? [{ label: `Restart to update (v${updateReady})`, click: installUpdate }] : []),
    { label: `Version ${app.getVersion()}`, enabled: false },
    { label: "Quit", click: () => { quitting = true; app.quit(); } },
  ]));
}

// ---------- notifications for new alerts (powder, tickets, price/fare drops, shows) ----------
const ALERT = /^Personal: (powder (alert|day)|ticket drop|game-day ticket drop|price drop|fare drop|show announced|on-sale now)/;
async function checkAlerts(first = false) {
  if (!cal.signedIn) return;
  const s = state.get();
  try {
    const now = new Date();
    const { events } = await cal.list_events({ fullText: "Personal", startTime: new Date(now - 2 * 864e5).toISOString(), endTime: new Date(+now + 3 * 864e5).toISOString() });
    glanceEvents = events; refreshGlance();
    cal.list_events({ fullText: "Flight to", startTime: new Date(now - 2 * 864e5).toISOString(), endTime: new Date(+now + 3 * 864e5).toISOString() }).then(r => { glanceFly = r.events || []; refreshGlance(); }).catch(() => {});
    const seen = new Set(s.seen || []);
    const fresh = events.filter(e => ALERT.test(e.summary || "") && !seen.has(e.id) && now - new Date(e.created) < 24 * 3600e3);
    fresh.forEach(e => seen.add(e.id));
    state.set({ ...s, seen: [...seen].slice(-300) });
    if (first || s.notify === false || !Notification.isSupported()) return;
    for (const e of fresh.slice(0, 3)) {
      const body = String(e.description || "").split("\n").find(l => l.trim() && !/^[A-Z0-9-]+:?\s/.test(l) && !/Pocket ID/.test(l)) || "";
      const n = new Notification({ title: e.summary.replace(/^Personal:\s*/, ""), body: body.slice(0, 180), icon: path.join(__dirname, "build", "icon.png") });
      n.on("click", show); n.show();
    }
  } catch { /* offline or signed out: try again next time */ }
}

// ---------- IPC from the page ----------
const wrap = (fn) => async (_e, ...a) => { try { return { ok: await fn(...a) }; } catch (err) { return { error: { code: err.code || "upstream_error", message: err.message } }; } };
ipcMain.handle("cal", wrap(async (tool, input) => {
  if (!["list_events", "create_event", "update_event", "delete_event"].includes(tool)) throw Object.assign(new Error("not allowed"), { code: "not_in_manifest" });
  try {
    const r = await cal[tool](input || {}); net.reached();
    // the page's own load is the freshest copy for the tray's Up next (a card marked done leaves it at once)
    if (tool === "list_events" && input?.fullText === "Personal" && Array.isArray(r?.events)) { glanceEvents = r.events; refreshGlance(); }
    if (tool === "list_events" && input?.fullText === "Flight to" && Array.isArray(r?.events)) { glanceFly = r.events; refreshGlance(); }
    return r;
  }
  catch (e) { if (!e.code && /fetch failed|network|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN/i.test(`${e.message} ${e.cause?.code || ""}`)) net.doubt(); if (e.code === "needs_reauth" && !cal.signedIn && !reauthShown) { reauthShown = true; setTimeout(() => { loadPage(); refreshTrayMenu(); reauthShown = false; }, 50); } throw e; }
}));
let reauthShown = false;
ipcMain.handle("ski", wrap(async () => {
  const base = (store.get().skiUrl || "").replace(/\/+$/, "").replace(/\/mcp$/, "");
  if (!base) throw Object.assign(new Error("Ski Outlook not set up"), { code: "server_not_connected" });
  const r = await fetch(base + "/api/weekend"); if (!r.ok) throw Object.assign(new Error("Ski Outlook " + r.status), { code: "server_unavailable" });
  return r.json();
}));
ipcMain.handle("openClaude", wrap(async (prompt) => {
  const q = encodeURIComponent(String(prompt || "").slice(0, 3000));
  // Claude desktop app if installed, otherwise the browser. Runs on your Claude plan.
  try { await shell.openExternal(`claude://claude.ai/new?q=${q}`); } catch { await shell.openExternal(`https://claude.ai/new?q=${q}`); }
  return true;
}));
ipcMain.handle("setup:get", wrap(async () => { const c = store.get(); return { clientId: c.clientId || "", hasSecret: !!c.clientSecret, skiUrl: c.skiUrl || "", signedIn: cal.signedIn }; }));
ipcMain.handle("setup:save", wrap(async (v) => { const c = store.get(); store.set({ ...c, clientId: v.clientId?.trim() || c.clientId, clientSecret: v.clientSecret?.trim() || c.clientSecret, skiUrl: (v.skiUrl ?? c.skiUrl ?? "").trim() }); return true; }));
ipcMain.handle("setup:signin", wrap(async () => { await cal.signIn(); refreshTrayMenu(); await checkAlerts(true); loadPage(); return true; }));
ipcMain.handle("setup:open", wrap(async () => { if (!win) return true; win.loadFile(path.join(__dirname, "renderer", "setup.html")); return true; }));

app.on("second-instance", (_e, argv) => { const w = openArg(argv); w ? openScreen(w) : show(); });
app.whenReady().then(() => {
  buildAppMenu();
  for (const e of ["unlock-screen", "resume"]) powerMonitor.on(e, () => setTimeout(() => { if (winCare) winCare.paint(); }, 1500));
  startedHidden = selfupdate.startHidden(process.argv, dataDir());
  pendingOpen = openArg(process.argv); if (pendingOpen === "update") pendingOpen = null;   // a leftover jump-list entry after updating
  // Lite + started hidden: no window (no page running) until My Life is opened from the tray or taskbar.
  if (!(startedHidden && !pendingOpen && liteOn())) createWindow();
  setJumpList();
  if (startedHidden && !pendingOpen && win) win.hide();
  buildTray();
  checkAlerts(true);
  setInterval(() => checkAlerts(false), 15 * 60e3);
  setInterval(() => refreshGlance(), 60e3);
  setupUpdates();
  // "Start with Windows": the old entry (named after the old id) may point at a bare npm-start electron.exe.
  // Remove it and register the installed app under its own id instead.
  if (app.isPackaged && process.platform === "win32") {
    const old = app.getLoginItemSettings({ name: "com.lostak.mylife" }).openAtLogin, now = app.getLoginItemSettings().openAtLogin;
    if (old) app.setLoginItemSettings({ openAtLogin: false, name: "com.lostak.mylife" });
    if (old || now) app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args: ["--hidden"] });
  }
});
app.on("before-quit", () => { quitting = true; });
app.on("window-all-closed", () => app.quit());
