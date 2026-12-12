// Pure snow math used by report.js, kept here so it can be tested without the network.
'use strict';
const localParts = (d, TZ = 'America/Denver') => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' }).formatToParts(d).map(x => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour + (+p.minute) / 60, weekday: p.weekday }; };
const addDays = (dateStr, n) => { const d = new Date(dateStr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** An NWS validTime ("2026-12-11T00:00:00+00:00/PT6H", "…/P1DT6H") → { start (ms), hours (at least 1) }. */
function span(validTime) {
  const [start, dur] = validTime.split('/');
  const hours = +((dur || '').match(/(\d+)H/) || [0, 1])[1] + 24 * +((dur || '').match(/P(\d+)D/) || [0, 0])[1];
  return { start: new Date(start).getTime(), hours: Math.max(1, hours) };
}

/** NWS snowfallAmount values ({ validTime: "2026-12-11T00:00:00+00:00/PT6H", value: mm }) → inches per "ski day"
 *  (snow from 6 PM the evening before through 6 PM counts for that day), spread evenly over each period's hours. */
function skiDays(vals, TZ) {
  const days = {};
  for (const v of vals || []) {
    const { start, hours } = span(v.validTime);
    const inches = (v.value || 0) / 25.4;
    for (let h = 0; h < hours; h++) {
      const lp = localParts(new Date(start + h * 3600e3), TZ);
      const day = lp.hour >= 18 ? addDays(lp.date, 1) : lp.date;
      days[day] = (days[day] || 0) + inches / hours;
    }
  }
  return days;
}

// NWS gridpoint units → °F / mph / mm (the grid says which it uses in each layer's uom, e.g. "wmoUnit:degC").
const toF = (v, uom = '') => /degF$/.test(uom) ? v : v * 9 / 5 + 32;
const toMph = (v, uom = '') => /m_s-1$/.test(uom) ? v * 2.23694 : /kn$|kt$/.test(uom) ? v * 1.15078 : /mi_h-1$|mph$/.test(uom) ? v : v / 1.609344;   // NWS default: km/h
const toMm = (v, uom = '') => /cm$/.test(uom) ? v * 10 : /in$/.test(uom) ? v * 25.4 : v;

/** Ski-day weather from the same NWS grid: { day: { lo, hi (°F), gust (mph), snowMm, liquidMm, daySnowMm } }.
 *  Temperature and wind gusts are for lift hours only (`open` to `close`, local time); daySnowMm is the snow forecast
 *  from `early` (6 AM, after the overnight stake reading) to `close`: what falls on top while you ski. Snow and liquid water
 *  (quantitativePrecipitation) use the ski-day buckets above, so snowMm / liquidMm is NWS's own snow-to-liquid
 *  ratio for that day – high (15+) is light, dry snow; low (under 10) is heavy, wet snow. */
function dayWeather(props, TZ, { open = 9, close = 16, early = 6 } = {}) {
  const out = {}, day = d => (out[d] ||= {});
  const liftHours = (layer, fn) => {
    for (const v of (layer && layer.values) || []) {
      if (v.value == null) continue;
      const { start, hours } = span(v.validTime);
      for (let h = 0; h < hours; h++) {
        const lp = localParts(new Date(start + h * 3600e3), TZ);
        if (lp.hour >= open && lp.hour < close) fn(day(lp.date), v.value, layer.uom);
      }
    }
  };
  const p = props || {};
  liftHours(p.temperature, (d, v, u) => { const f = toF(v, u); d.lo = Math.min(d.lo ?? f, f); d.hi = Math.max(d.hi ?? f, f); });
  liftHours(p.windGust, (d, v, u) => { d.gust = Math.max(d.gust ?? 0, toMph(v, u)); });
  for (const [key, layer] of [['snowMm', p.snowfallAmount], ['liquidMm', p.quantitativePrecipitation]]) {
    for (const v of (layer && layer.values) || []) {
      const { start, hours } = span(v.validTime);
      for (let h = 0; h < hours; h++) {
        const lp = localParts(new Date(start + h * 3600e3), TZ);
        const d = day(lp.hour >= 18 ? addDays(lp.date, 1) : lp.date), mm = toMm(v.value || 0, layer.uom) / hours;
        d[key] = (d[key] || 0) + mm;
        if (key === 'snowMm' && lp.hour >= early && lp.hour < close) d.daySnowMm = (d.daySnowMm || 0) + mm;
      }
    }
  }
  return out;
}

/** SNOTEL hourly snow depth ({ date: "2026-12-11 06:00", value: in }) → new snow over the last 24 h: latest depth minus
 *  the lowest of the 6 readings ending 24 h before it (settling and sensor noise make a single reading jumpy).
 *  threeDay: the same rise over the last 72 h (never less than the 24 h one, since last night's snow is part of it), so a
 *  storm that ended two days ago still shows; null when the readings don't reach back 72 h. Settling makes it read a little low. */
function newSnow(values) {
  const vals = (values || []).filter(v => v.value != null).map(v => ({ t: v.date, v: +v.value })).sort((a, b) => a.t.localeCompare(b.t));
  if (vals.length < 2) return null;
  const last = vals[vals.length - 1], at = s => new Date(s.replace(' ', 'T') + 'Z').getTime();
  const before = h => vals.filter(v => at(v.t) <= at(last.t) - h * 3600e3).slice(-6).map(v => v.v);
  const dayAgo = before(24), threeAgo = before(72);
  const base = dayAgo.length ? Math.min(...dayAgo) : Math.min(...vals.map(v => v.v));
  const fresh = Math.max(0, last.v - base);
  return { newSnow: fresh, threeDay: threeAgo.length ? Math.max(fresh, last.v - Math.min(...threeAgo)) : null, depth: last.v, at: last.t };
}

module.exports = { localParts, addDays, skiDays, dayWeather, newSnow };
