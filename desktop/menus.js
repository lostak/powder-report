// The Windows app's menus, as plain templates (no Electron here, so appcheck/keys.test.js checks them in Node).
//   contextMenu(params): the right-click menu for a page spot. Cut, Copy, Paste and Select all, each greyed out
//     when it can't be done there (Chromium's editFlags say what can: no Cut or Paste outside a text box, no Copy
//     with nothing selected); Undo and Redo in a text box; spelling fixes for a misspelled word; Copy link on a link.
//     null where there's nothing to offer (no text box, no selection, no link): no empty menu.
//   appMenu(on): the window's menu (hidden; Alt shows it). Its Edit roles give every text box Ctrl+Z / Ctrl+Y /
//     Ctrl+X / Ctrl+C / Ctrl+V / Ctrl+A. View → Refresh (Ctrl+R) asks the page to refresh its data in place; the page
//     takes Ctrl+R and F5 itself first, so the accelerator only runs from the menu or on a page without its own.
//     Reload the whole app stays on Ctrl+Shift+R, as does the developer tools' Ctrl+Shift+I.
'use strict';

function contextMenu(params = {}, { replaceMisspelling, copyLink } = {}) {
  const f = params.editFlags || {}, edit = !!params.isEditable;
  const sel = String(params.selectionText || "").trim().length > 0, link = /^https?:/i.test(params.linkURL || "");
  if (!edit && !sel && !link) return null;
  const out = [];
  // a misspelled word in a text box: its suggestions first, as in Word or Chrome
  if (edit && params.misspelledWord) {
    const sug = (params.dictionarySuggestions || []).slice(0, 5);
    for (const s of sug) out.push({ label: s, click: () => replaceMisspelling?.(s) });
    if (!sug.length) out.push({ label: "No spelling suggestions", enabled: false });
    out.push({ type: "separator" });
  }
  if (edit) out.push({ role: "undo", label: "Undo", accelerator: "CmdOrCtrl+Z", enabled: !!f.canUndo },
    { role: "redo", label: "Redo", accelerator: "CmdOrCtrl+Y", enabled: !!f.canRedo }, { type: "separator" });
  out.push(
    { role: "cut", label: "Cut", accelerator: "CmdOrCtrl+X", enabled: edit && !!f.canCut },
    { role: "copy", label: "Copy", accelerator: "CmdOrCtrl+C", enabled: !!f.canCopy },
    { role: "paste", label: "Paste", accelerator: "CmdOrCtrl+V", enabled: edit && !!f.canPaste },
    { type: "separator" },
    { role: "selectAll", label: "Select all", accelerator: "CmdOrCtrl+A", enabled: f.canSelectAll !== false });
  if (link) out.push({ type: "separator" }, { label: "Copy link address", click: () => copyLink?.(params.linkURL) });
  return out;
}

function appMenu(on = {}) {
  return [
    { label: "&Edit", submenu: [
      { role: "undo", label: "Undo", accelerator: "CmdOrCtrl+Z" },
      { role: "redo", label: "Redo", accelerator: "CmdOrCtrl+Y" },
      { type: "separator" },
      { role: "cut", label: "Cut", accelerator: "CmdOrCtrl+X" },
      { role: "copy", label: "Copy", accelerator: "CmdOrCtrl+C" },
      { role: "paste", label: "Paste", accelerator: "CmdOrCtrl+V" },
      { type: "separator" },
      { role: "selectAll", label: "Select all", accelerator: "CmdOrCtrl+A" },
    ] },
    { label: "&View", submenu: [
      { label: "Refresh", accelerator: "CmdOrCtrl+R", click: () => on.refresh?.() },
      { label: "Reload the whole app", accelerator: "CmdOrCtrl+Shift+R", click: () => on.reloadApp?.() },
      { type: "separator" },
      { role: "resetZoom", label: "Actual size" }, { role: "zoomIn", label: "Zoom in" }, { role: "zoomOut", label: "Zoom out" },
      { type: "separator" },
      { role: "togglefullscreen", label: "Full screen" },
      { role: "toggleDevTools", label: "Developer tools", accelerator: "CmdOrCtrl+Shift+I" },
    ] },
    { label: "&Window", submenu: [{ role: "minimize", label: "Minimize" }, { role: "close", label: "Close" }] },
  ];
}

// wiring, shared by main.js and the Electron test (appcheck/fixtures/electron/main.js): e = require("electron")
function attachContextMenu(win, e) {
  win.webContents.on("context-menu", (_ev, params) => {
    const t = contextMenu(params, { replaceMisspelling: (w) => win.webContents.replaceMisspelling(w), copyLink: (u) => e.clipboard.writeText(u) });
    if (t) e.Menu.buildFromTemplate(t).popup({ window: win });
  });
}
function setAppMenu(getWin, e) {
  e.Menu.setApplicationMenu(e.Menu.buildFromTemplate(appMenu({
    refresh: () => getWin()?.webContents.send("refresh"),
    reloadApp: () => getWin()?.webContents.reloadIgnoringCache(),
  })));
}

module.exports = { contextMenu, appMenu, attachContextMenu, setAppMenu };
