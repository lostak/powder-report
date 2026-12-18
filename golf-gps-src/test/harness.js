// Runs Golf GPS's own <script> from index.html, unchanged, in a Node vm sandbox: a tiny fake DOM, a Leaflet stub
// whose distance() is Leaflet 1.9.4's CRS.Earth.distance (haversine, R = 6371000 m), fake GPS, fake fetch, fixed
// clock. Tests then read what the app shows (the Front/Center/Back numbers, the scorecard, the handicap panel).
// Offline and deterministic: nothing here touches the network.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

/** The app's inline script (the last <script> without a src). */
function appScript() {
  const blocks = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  if (!blocks.length) throw new Error('index.html: inline <script> not found');
  return blocks[blocks.length - 1];
}

/** The script is one { … } block; a line added before its closing brace hands a few internals to the tests. */
function withProbe(src) {
  const end = src.lastIndexOf('}');
  if (end < 0) throw new Error('index.html: app block not found');
  const probe = '\n;globalThis.__app={get holes(){return holes},get greens(){return greens},greenFor,hIndex,courseHcp,' +
    'adjustedGross,load,COURSE,CITY,get hole(){return hole},get course(){return course}};\n';
  return src.slice(0, end) + probe + src.slice(end);
}

// ---- Leaflet stub -------------------------------------------------------------------------------------------
class LatLng {
  constructor(lat, lng) { this.lat = lat; this.lng = lng; }
  equals(o) { return o && Math.abs(o.lat - this.lat) < 1e-9 && Math.abs(o.lng - this.lng) < 1e-9; }
}
const toLL = (a, b) => (a instanceof LatLng ? a : Array.isArray(a) ? new LatLng(a[0], a[1]) :
  a && typeof a === 'object' ? new LatLng(a.lat, a.lng ?? a.lon) : new LatLng(a, b));

/** Leaflet 1.9.4 src/geo/crs/CRS.Earth.js, verbatim math. */
function earthDistance(p1, p2) {
  const a1 = toLL(p1), a2 = toLL(p2);
  const R = 6371000, rad = Math.PI / 180, lat1 = a1.lat * rad, lat2 = a2.lat * rad;
  const sinDLat = Math.sin((a2.lat - a1.lat) * rad / 2), sinDLon = Math.sin((a2.lng - a1.lng) * rad / 2);
  const a = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function leaflet(log) {
  const layer = extra => Object.assign({
    latlng: null, latlngs: [], onMap: false, handlers: {},
    addTo() { this.onMap = true; return this; },
    setLatLng(p) { this.latlng = toLL(p); return this; },
    getLatLng() { return this.latlng; },
    setLatLngs(a) { this.latlngs = a; return this; },
    setRadius(r) { this.radius = r; return this; },
    clearLayers() { log.cleared++; return this; },
    on(e, f) { this.handlers[e] = f; return this; },
  }, extra);
  const map = {
    handlers: {}, zoom: 16, center: null,
    setView(c, z) { this.center = toLL(c); if (z) this.zoom = z; log.views.push([this.center, z]); return this; },
    fitBounds(b) { log.fits.push(b); return this; },
    distance: earthDistance,
    on(e, f) { this.handlers[e] = f; return this; },
    getZoom() { return this.zoom; },
    getCenter() { return this.center; },
  };
  const L = {
    map: () => map,
    tileLayer: () => layer(),
    circleMarker: p => layer({ latlng: toLL(p) }),
    circle: p => layer({ latlng: toLL(p) }),
    marker: p => layer({ latlng: toLL(p) }),
    layerGroup: () => layer(),
    polyline: a => layer({ latlngs: a }),
    polygon: a => { log.polygons.push(a); return layer({ latlngs: a }); },
    latLng: toLL,
    latLngBounds: pts => pts,
  };
  return { L, map };
}

// ---- fake DOM -----------------------------------------------------------------------------------------------
function makeDocument() {
  const els = {};
  const el = id => els[id] || (els[id] = {
    id, textContent: '', value: '', innerHTML: '', style: {}, dataset: {}, listeners: {}, onclick: null,
    classList: {
      set: new Set(),
      add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); },
      toggle(c, on) { (on ?? !this.set.has(c)) ? this.set.add(c) : this.set.delete(c); },
      contains(c) { return this.set.has(c); },
    },
    addEventListener(t, f) { this.listeners[t] = f; },
  });
  return { getElementById: el, els };
}

/** A fake fetch: answers each URL from `routes` (first matching test wins), records every request. */
function makeFetch(routes, log) {
  return (url, opts = {}) => {
    const body = opts.body ? decodeURIComponent(String(opts.body).replace(/^data=/, '')) : '';
    log.requests.push({ url, body });
    for (const r of routes) {
      if (r.match(url, body)) return Promise.resolve({ ok: true, json: () => Promise.resolve(r.reply(url, body)) });
    }
    return Promise.reject(new Error('offline: ' + url));
  };
}

const FIXED_NOW = Date.UTC(2026, 11, 18, 18, 0, 0); // 18 Dec 2026, 11:00 in Denver

/**
 * Boots the app. `storage` pre-fills localStorage (values are JSON-encoded like the app's own ss()).
 * `routes` answer Overpass / Nominatim. Returns handles to drive it.
 */
function boot({ storage = {}, routes = [] } = {}) {
  const log = { requests: [], views: [], fits: [], polygons: [], cleared: 0 };
  const store = new Map(Object.entries(storage).map(([k, v]) => [k, JSON.stringify(v)]));
  const localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  let watch = null;
  const intervals = [];
  const { L, map } = leaflet(log);
  const document = makeDocument();
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(FIXED_NOW); }
    static now() { return FIXED_NOW; }
  }
  const sandbox = {
    console, Math, JSON, Promise, Object, Array, String, Number, parseInt, parseFloat, encodeURIComponent, Date: FixedDate,
    document, localStorage,
    navigator: { geolocation: { watchPosition: (ok, err) => { watch = { ok, err }; return 1; } } },
    fetch: makeFetch(routes, log),
    setInterval: (f, ms) => { intervals.push({ f, ms }); return intervals.length; },
  };
  sandbox.window = sandbox;
  sandbox.window.L = L;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(withProbe(appScript()), sandbox, { filename: 'index.html' });
  const $ = id => document.getElementById(id);
  const app = {
    $, map, log, app: sandbox.__app, intervals,
    storage: k => (store.has(k) ? JSON.parse(store.get(k)) : undefined),
    /** A GPS fix. */
    gps(lat, lng, accuracy = 5) { watch.ok({ coords: { latitude: lat, longitude: lng, accuracy } }); },
    gpsError(message) { watch.err({ message }); },
    click(id, event) { $(id).onclick(event || {}); },
    /** A tap on the map. */
    tap(lat, lng) { map.handlers.click({ latlng: new LatLng(lat, lng) }); },
    /** The numbers in the Front / Center / Back boxes. */
    fcb() { return [$('df').textContent, $('dc').textContent, $('db').textContent].map(String); },
    settle: () => new Promise(r => setImmediate(r)),
  };
  return app;
}

module.exports = { boot, earthDistance, LatLng, appScript, FIXED_NOW };
