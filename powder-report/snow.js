// Pure snow math used by report.js, kept here so it can be tested without the network.
'use strict';
const localParts = (d, TZ = 'America/Denver') => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' }).formatToParts(d).map(x => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour + (+p.minute) / 60, weekday: p.weekday }; };
const addDays = (dateStr, n) => { const d = new Date(dateStr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** NWS snowfallAmount values ({ validTime: "2026-12-11T00:00:00+00:00/PT6H", value: mm }) → inches per "ski day"
 *  (snow from 6 PM the evening before through 6 PM counts for that day), spread evenly over each period's hours. */
function skiDays(vals, TZ) {
  const days = {};
  for (const v of vals || []) {
    const [start, dur] = v.validTime.split('/');
    const hours = +(dur.match(/(\d+)H/) || [0, 1])[1] + 24 * +(dur.match(/P(\d+)D/) || [0, 0])[1];
    const inches = (v.value || 0) / 25.4;
    for (let h = 0; h < Math.max(1, hours); h++) {
      const lp = localParts(new Date(new Date(start).getTime() + h * 3600e3), TZ);
      const day = lp.hour >= 18 ? addDays(lp.date, 1) : lp.date;
      days[day] = (days[day] || 0) + inches / Math.max(1, hours);
    }
  }
  return days;
}

/** SNOTEL hourly snow depth ({ date: "2026-12-11 06:00", value: in }) → new snow over the last 24 h: latest depth minus
 *  the lowest of the 6 readings ending 24 h before it (settling and sensor noise make a single reading jumpy). */
function newSnow(values) {
  const vals = (values || []).filter(v => v.value != null).map(v => ({ t: v.date, v: +v.value })).sort((a, b) => a.t.localeCompare(b.t));
  if (vals.length < 2) return null;
  const last = vals[vals.length - 1], at = s => new Date(s.replace(' ', 'T') + 'Z').getTime();
  const dayAgo = vals.filter(v => at(v.t) <= at(last.t) - 24 * 3600e3);
  const base = dayAgo.length ? Math.min(...dayAgo.slice(-6).map(v => v.v)) : Math.min(...vals.map(v => v.v));
  return { newSnow: Math.max(0, last.v - base), depth: last.v, at: last.t };
}

module.exports = { localParts, addDays, skiDays, newSnow };
