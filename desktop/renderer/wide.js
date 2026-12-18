// My Life – wide-screen layout helper: wraps each section heading with the cards under it in a .grp block so the
// wide layout (wide.css) can flow whole groups into columns. Harmless on phones (the blocks just stack as before).
(() => {
  const group = (sec) => {
    const kids = [...sec.children];
    if (!kids.some(k => k.tagName === "H2")) return;
    // moving a node drops focus: keep the field you're typing in (quick add, a search) focused, cursor and all
    const a = document.activeElement, keep = a && a !== document.body && sec.contains(a) ? a : null;
    const sel = keep && typeof keep.selectionStart === "number" ? [keep.selectionStart, keep.selectionEnd] : null;
    let g = null;
    for (const k of kids) {
      if (k.classList && k.classList.contains("grp")) { g = null; continue; }
      if (k.tagName === "H2" || !g) { g = document.createElement("div"); g.className = "grp"; sec.insertBefore(g, k); }
      g.appendChild(k);
    }
    if (keep && keep.isConnected && document.activeElement !== keep) {
      keep.focus({ preventScroll: true });
      if (sel) try { keep.setSelectionRange(sel[0], sel[1]); } catch (e) { /* not a text field */ }
    }
  };
  const watch = (sec) => { group(sec); new MutationObserver(() => group(sec)).observe(sec, { childList: true }); };
  const start = () => {
    document.querySelectorAll("section[id^='tab-']").forEach(watch);
    const nav = document.querySelector("nav .in");                       // the sidebar's name (hidden on phones)
    if (nav && !nav.querySelector(".brand")) { const b = document.createElement("div"); b.className = "brand"; b.setAttribute("aria-hidden", "true"); b.innerHTML = "My <span>Life</span>"; nav.prepend(b); }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
