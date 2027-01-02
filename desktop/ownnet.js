"use strict";
// Is this PC online? The browser's own answer (navigator.onLine) stays "yes" on a plane, because Tailscale and other virtual
// networks are still up. My Life then tried to save a change at once, failed and put it back, instead of keeping it for later.
//   'none'  no network here, or one that leads nowhere
//   'door'  a network that answers with a page of its own: it wants him to sign in first (a hotel, a plane)
//   'up'    the internet works
// wired(), get() and look() are the ones from Gertrude (src/remote/ownnet.js). The two addresses are those Android and Windows
// use themselves; nothing about him is sent.
const http = require('http');
const os = require('os');

const PROBES = [
  { url: 'http://connectivitycheck.gstatic.com/generate_204', good: (status) => status === 204 },
  { url: 'http://www.msftconnecttest.com/connecttest.txt', good: (status, text) => status === 200 && text.trim() === 'Microsoft Connect Test' },
];

const NOT_REAL = /tailscale|vethernet|virtualbox|vmware|wsl|hyper-v|docker|expressvpn|wireguard|loopback|^utun|^tun\d|^lo\d?$/i;
/** True when this machine is on some network of its own; Tailscale's and the virtual ones stay up without any. */
function wired(ifaces) {
  return Object.entries(ifaces || {}).some(([name, list]) => !NOT_REAL.test(name) && (list || []).some((a) => {
    if (!a || a.internal) return false;
    if (a.family === 'IPv6' || a.family === 6) return /^[23]/.test(a.address); // one from the internet, not fe80 or fd
    const [p, q] = a.address.split('.').map(Number);
    return !(p === 169 && q === 254) && !(p === 100 && q >= 64 && q < 128 && a.netmask === '255.255.255.255');
  }));
}

function get(url, ms) {
  return new Promise((done) => {
    const req = http.get(url, { agent: false, timeout: ms }, (res) => {
      let text = ''; res.setEncoding('utf8');
      res.on('data', (d) => { text += d; if (text.length > 4096) { req.destroy(); done({ status: res.statusCode, text }); } });
      res.on('end', () => done({ status: res.statusCode, text })); res.on('error', () => done(null));
    });
    const t = setTimeout(() => { req.destroy(); done(null); }, ms);
    req.on('close', () => clearTimeout(t)); req.on('timeout', () => req.destroy()); req.on('error', () => done(null));
  });
}

async function look({ ifaces = os.networkInterfaces(), fetch = get, ms = 5000 } = {}) {
  if (!wired(ifaces)) return 'none';
  const answers = await Promise.all(PROBES.map(async (p) => { const r = await fetch(p.url, ms); return r ? (p.good(r.status, r.text || '') ? 'up' : 'door') : 'none'; }));
  return answers.includes('up') ? 'up' : answers.includes('door') ? 'door' : 'none';
}

/**
 * Keeps an eye on it: `on` is true while the internet works. Looks when this PC's own network comes or goes (a look at the
 * list of networks every few seconds, nothing is sent), when the calendar could not be reached (doubt()), and every 15 s
 * while it is off. reached() = the calendar just answered, so it is on.
 */
function watch({ change, look: ask = look, ifaces = os.networkInterfaces, tick = 4000, again = 15000 }) {
  const s = { on: wired(ifaces()), busy: false, next: 0, had: null, n: 0 };
  const set = (on) => { if (s.on !== on) { s.on = on; change(on); } };
  const round = async () => {
    if (s.busy) return; s.busy = true; const n = ++s.n;
    let r = 'up'; try { r = await ask({ ifaces: ifaces() }); } catch { /* can't tell: then it is not said to be off */ }
    s.busy = false; if (n !== s.n) return; // the calendar answered meanwhile
    s.next = r === 'up' ? 0 : Date.now() + again; set(r === 'up');
  };
  const see = () => {
    const now = wired(ifaces()); const moved = s.had !== null && now !== s.had; s.had = now;
    if (!now) { s.next = 0; s.n++; s.busy = false; set(false); return; }
    if (moved || (!s.on && !s.next) || (s.next && Date.now() >= s.next)) round();
  };
  s.had = s.on; const t = setInterval(see, tick); if (t.unref) t.unref();
  return { get on() { return s.on; }, doubt: () => { if (s.on) round(); }, reached: () => { s.n++; s.busy = false; s.next = 0; set(true); }, see, stop: () => clearInterval(t) };
}

module.exports = { look, wired, get, watch };
