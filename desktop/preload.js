// Gives the My Life page the same `window.claude.use("mcp")` interface it has inside Claude,
// backed by Google Calendar directly. Ask Claude opens the Claude desktop app instead.
const { contextBridge, ipcRenderer } = require("electron");

// navigator.onLine says "yes" on a plane (Tailscale's network is up): the page gets the real answer, and hears when it changes (ownnet.js).
contextBridge.executeInMainWorld({ args: [ipcRenderer.sendSync("net:now")], func: (on) => {
  let now = on; Object.defineProperty(Navigator.prototype, "onLine", { configurable: true, get: () => now });
  window.addEventListener("lifedesktop:net", (e) => { if (now === e.detail) return; now = e.detail; window.dispatchEvent(new Event(now ? "online" : "offline")); });
} });
ipcRenderer.on("net", (_e, on) => contextBridge.executeInMainWorld({ args: [on], func: (v) => { window.dispatchEvent(new CustomEvent("lifedesktop:net", { detail: v })); } }));

const call = async (ch, ...a) => { const r = await ipcRenderer.invoke(ch, ...a); if (r.error) throw r.error; return r.ok; };

const mcp = {
  async callTool(server, tool, input) {
    if (server === "Google Calendar") return { payload: await call("cal", tool, input) };
    if (server === "Ski Outlook" && tool === "get_weekend_outlook") return { payload: await call("ski") };
    throw { code: "server_not_connected", message: server + " isn't available in the desktop app" };
  },
  async invalidate() {},
};

contextBridge.exposeInMainWorld("claude", { use: async (name) => (name === "mcp" ? mcp : null) });
contextBridge.exposeInMainWorld("lifeDesktop", {
  openClaude: (prompt) => call("openClaude", prompt),
  getSetup: () => call("setup:get"),
  saveSetup: (v) => call("setup:save", v),
  signIn: () => call("setup:signin"),
  openSetup: () => call("setup:open"),
  onOpen: (cb) => ipcRenderer.on("open", (_e, what) => cb(what)),
  onRefresh: (cb) => ipcRenderer.on("refresh", () => cb()),   // View → Refresh in the window's menu
});
