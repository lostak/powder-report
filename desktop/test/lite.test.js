// lite.js: My Life on the laptop. Lite everywhere but the desktop hub; the injected CSS and frame cap really limit work.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const lite = require("../lite");

test("auto: lite on any PC but the desktop hub; the tray choice wins", () => {
  assert.strictEqual(lite.decide("auto", false), true);
  assert.strictEqual(lite.decide(undefined, false), true);
  assert.strictEqual(lite.decide("auto", true), false);
  assert.strictEqual(lite.decide("on", true), true);
  assert.strictEqual(lite.decide("off", false), false);
  assert.strictEqual(lite.isHubPC((p) => p === lite.HUB_MARKER), true);
  assert.strictEqual(lite.isHubPC(() => false), false);
  assert.strictEqual(lite.isHubPC(() => { throw new Error("no E:"); }), false);
});

test("lite CSS drops blur and looping decoration but keeps the refresh spinner turning", () => {
  assert.match(lite.CSS, /backdrop-filter: none !important/);
  assert.match(lite.CSS, /animation-iteration-count: 1 !important/);
  assert.match(lite.CSS, /#refresh\.spin:disabled \{ animation: spin 1s linear infinite !important; animation-iteration-count: infinite !important; \}/);
});

test("frame cap: 60 fps of requests run about 15 times a second, every callback still runs, cancel works", () => {
  // A fake page clock: the real requestAnimationFrame fires every 16.7 ms.
  let t = 0; let pending = [];
  const win = { requestAnimationFrame: (fn) => { pending.push(fn); return pending.length; }, cancelAnimationFrame: () => {}, setTimeout };
  win.window = win;
  vm.runInNewContext(lite.RAF_SCRIPT, win);
  let frames = 0;
  const loop = () => { frames++; win.requestAnimationFrame(loop); };
  win.requestAnimationFrame(loop);
  const cancelled = win.requestAnimationFrame(() => { throw new Error("cancelled callback ran"); });
  win.cancelAnimationFrame(cancelled);
  for (let i = 0; i < 60; i++) { t += 1000 / 60; const run = pending; pending = []; run.forEach((fn) => fn(t)); }
  assert.ok(frames >= 14 && frames <= 16, `${frames} frames in one second`);
  assert.strictEqual(vm.runInNewContext(lite.RAF_SCRIPT, win), true, "a second injection is harmless");
});

test("main.js: lite + started hidden loads no page; lite CSS and the frame cap go in on every page load", () => {
  const main = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
  assert.match(main, /if \(!\(startedHidden && !pendingOpen && liteOn\(\)\)\) createWindow\(\);/);
  assert.match(main, /win\.webContents\.on\("dom-ready", \(\) => \{\s*if \(!liteOn\(\)\) return;\s*win\.webContents\.insertCSS\(lite\.CSS\)/);
  assert.match(main, /executeJavaScript\(lite\.RAF_SCRIPT\)/);
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"));
  for (const f of ["lite.js", "selfupdate.js"]) assert.ok(require("../scripts/pkgcheck").isPacked(f, pkg.build.files), f + " is packaged");
});

test("lite runs without a separate graphics process, switched on before the app is ready", () => {
  const calls = [];
  lite.lowMemory({ disableHardwareAcceleration: () => calls.push("disable"), commandLine: { appendSwitch: (s) => calls.push(s) } });
  assert.deepStrictEqual(calls, ["disable", "in-process-gpu"]);
  const main = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
  const at = main.indexOf("if (liteOn()) lite.lowMemory(app);");
  assert.ok(at > 0 && at < main.indexOf("app.whenReady()"), "main.js applies it in lite, before ready");
  assert.ok(at > main.indexOf("const state = {"), "after the saved tray choice can be read");
});
