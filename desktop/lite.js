// Lite mode for My Life on Windows (Bradley, Dec 18 2026: the laptop's CPU was maxed; "I want everything to run
// smoothly here"). Same screens and buttons; what it changes:
//   - started with Windows, the page isn't even loaded until you open My Life (alerts are checked by the app
//     itself, not the page, so they still arrive);
//   - no blurred see-through bars and no looping decorative animations (the refresh spinner still turns);
//   - moving pictures (workout figures, shot diagrams) draw 15 times a second instead of 60.
// Auto: lite on every PC except the desktop hub (the PC that has E:\Claude\Gertrude\config\projects.json, the same
// rule Gertrude uses). The tray menu can force it on or off for this PC.
"use strict";
const fs = require("node:fs");

const HUB_MARKER = "E:/Claude/Gertrude/config/projects.json";
const CHOICES = ["auto", "on", "off"];
const FPS = 15;

function decide(choice, isHub) {
  if (choice === "on") return true;
  if (choice === "off") return false;
  return !isHub;
}
const isHubPC = (exists = fs.existsSync) => { try { return !!exists(HUB_MARKER); } catch { return false; } };

// Injected into the page in lite mode (webContents.insertCSS): no backdrop blur, no repeating decoration.
const CSS = `
*, *::before, *::after { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; animation-iteration-count: 1 !important; transition-duration: 0s !important; }
nav { background: #0b1220 !important; }
header #refresh.spin:disabled { animation: spin 1s linear infinite !important; animation-iteration-count: infinite !important; }
`;

// Run in the page (webContents.executeJavaScript, main world, before the app's own scripts start drawing):
// requestAnimationFrame callbacks run at most FPS times a second. Animations keep working, just with fewer frames.
const RAF_SCRIPT = `(() => {
  if (window.__liteRaf) return true;
  window.__liteRaf = true;
  const raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window);
  const gap = 1000 / ${FPS};
  let last = 0, queue = new Map(), seq = 0, handle = 0;
  function pump(t) {
    handle = 0;
    if (t - last < gap - 1) { handle = raf(pump); return; }
    last = t;
    const run = queue; queue = new Map();
    run.forEach((fn) => { try { fn(t); } catch (e) { setTimeout(() => { throw e; }); } });
  }
  window.requestAnimationFrame = (fn) => { const id = ++seq; queue.set(id, fn); if (!handle) handle = raf(pump); return id; };
  window.cancelAnimationFrame = (id) => { queue.delete(id); if (!queue.size && handle) { caf(handle); handle = 0; } };
  return true;
})()`;

// Lite also runs without a separate graphics process. Measured on the laptop (Dec 18 2026): each of our apps' GPU
// process held 60-150 MB of private memory, and the laptop has under 1 GB free. With hardware acceleration off and
// the GPU work kept in the main process, Roost in the tray went from 99 to 42 MB private. Lite pages have no moving
// effects, so the processor draws them as easily. Must run before the app is ready (a tray change applies next start).
const LOW_MEMORY_SWITCHES = ["in-process-gpu"];
function lowMemory(app) {
  app.disableHardwareAcceleration();
  for (const s of LOW_MEMORY_SWITCHES) app.commandLine.appendSwitch(s);
}

module.exports = { decide, isHubPC, CSS, RAF_SCRIPT, CHOICES, FPS, HUB_MARKER, LOW_MEMORY_SWITCHES, lowMemory };
