// Season context for the morning report, from SNOTEL daily data (USDA AWDB, public, no key) at the snow stake nearest
// each mountain – the same stations the overnight numbers come from:
//  - snowpack vs normal: snow water at the stake today as a % of its 1991–2020 median for the date, the number
//    Colorado uses to say whether it's a good or a thin year;
//  - a weekly forecast check: what NWS forecast a day ahead for each ski day last week (saved by each morning report,
//    state.dayAhead) against how much the stake's snow depth rose those days, so you know how far to trust the inches.
// Pure: report.js fetches the data, tests hand it canned rows.
'use strict';
const addDays = (dateStr, n) => { const d = new Date(dateStr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const md = dateStr => new Date(dateStr + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** A reading as a number, or null: AWDB sends numbers, but a blank, "NaN" or a string number shouldn't become 0" or NaN%. */
const num = x => x == null || x === '' || typeof x === 'boolean' ? null : Number.isFinite(+x) ? +x : null;

/** The station rows of an AWDB /data answer, whatever shape it comes in: the documented array of rows, one bare row,
 *  or rows wrapped in { data: [...] }. Anything else (an error object, text, null) is no rows. */
function stationRows(body) {
  if (Array.isArray(body)) return body.filter(r => r && typeof r === 'object');
  if (body && typeof body === 'object') {
    if (body.stationTriplet) return [body];
    for (const k of ['data', 'results', 'items']) if (Array.isArray(body[k]) && body[k].some(r => r && r.stationTriplet)) return stationRows(body[k]);
  }
  return [];
}

/** AWDB /data rows ([{ stationTriplet, data: [{ stationElement: { elementCode, ordinal }, values: [{ date, value, median }] }] }])
 *  → { '335:CO:SNTL': { WTEQ: { '2026-12-11': { value, median } }, SNWD: { … } } }. Dates trimmed to YYYY-MM-DD.
 *  Defensive, since the live answer is only known from AWDB's docs: any shape stationRows() takes; numbers sent as
 *  strings; blank / null / missing values dropped and a blank or missing median kept as null (that day gives no %);
 *  a station split over several rows merged; and where a stake has a second sensor for the same element
 *  (ordinal 2+), only the first one is read, so two sensors' depths never mix into a fake rise or drop. */
function byStation(body) {
  const out = {}, ord = {};   // ord: the sensor ordinal each station/element series was read from
  for (const row of stationRows(body)) for (const el of Array.isArray(row.data) ? row.data : []) {
    if (!el || typeof el !== 'object') continue;
    const se = el.stationElement || {}, code = se.elementCode || el.elementCode;
    if (!code || !row.stationTriplet) continue;
    const key = `${row.stationTriplet}|${code}`, o = num(se.ordinal) ?? 1;
    if (ord[key] != null && o > ord[key]) continue;   // a later sensor: keep the first one's series
    const st = (out[row.stationTriplet] ||= {});
    if (ord[key] != null && o < ord[key]) st[code] = {};   // the first sensor came after a later one: it wins
    ord[key] = o;
    const series = (st[code] ||= {});
    for (const v of Array.isArray(el.values) ? el.values : []) {
      const value = v && num(v.value);
      if (value == null || !v.date) continue;
      series[String(v.date).slice(0, 10)] = { value, median: num(v.median) };
    }
  }
  return out;
}

/** Why there's no snowpack line though SNOTEL answered: '' when there's nothing to explain (a line was made, or the
 *  stakes simply have no snow water yet), else a few words for the report's "couldn't read" note. A snow water series
 *  with values but not one median means the answer had no medians at all, the sign AWDB changed the field. */
function snowpackGap(pick, data) {
  const series = [...new Set(Object.values(pick))].map(id => data[id] && data[id].WTEQ).filter(s => s && Object.keys(s).length);
  if (!series.length) return Object.keys(data).length ? '' : 'no stations in the answer';
  return series.some(s => Object.values(s).some(v => v.median != null)) ? '' : 'no medians in the answer';
}

/** The latest snow water equivalent with a usable median → { date, swe, median, pct }, or null. A median under half
 *  an inch (a stake that is usually bare this early) would make the % meaningless, so it's skipped. */
function snowpack(wteq, minMedian = 0.5) {
  const d = Object.keys(wteq || {}).sort().reverse().find(k => wteq[k] && wteq[k].median >= minMedian && Number.isFinite(wteq[k].value));
  if (!d) return null;
  const { value, median } = wteq[d];
  return { date: d, swe: value, median, pct: Math.round(100 * value / median) };
}

/** '*Snowpack vs normal:* Steamboat 112% · Winter Park, Eldora 85% · Copper 64%' – mountains that share a stake share a
 *  number, so they share an entry; fullest first. pick: { mountain: stationId } (config order); data: byStation(). */
function snowpackLine(pick, data) {
  const groups = new Map();
  for (const [name, id] of Object.entries(pick)) {
    const sp = snowpack(data[id] && data[id].WTEQ);
    if (!sp) continue;
    if (!groups.has(id)) groups.set(id, { names: [], pct: sp.pct });
    groups.get(id).names.push(name);
  }
  if (!groups.size) return '';
  const list = [...groups.values()].sort((a, b) => b.pct - a.pct);   // stable: ties keep config order
  return `*Snowpack vs normal:* ${list.map(g => `${g.names.join(', ')} ${g.pct}%`).join(' · ')}`;
}

/** Snow that fell on each day at a stake ≈ the rise in its daily (start-of-day) snow depth into the next day.
 *  Settling makes this read a little low in a long storm, which the verdict below allows for. */
const depthRise = (snwd, d) => {
  const a = snwd && snwd[d], b = snwd && snwd[addDays(d, 1)];
  return a && b ? Math.max(0, b.value - a.value) : null;
};

/**
 * Last week's forecast check, for the 7 ski days before `date`: '*Forecast check, Dec 7–13:* NWS was about right –
 * Steamboat 14" forecast → 11" fell · Winter Park 6" → 9"'.
 * dayAhead: { skiDay: { mountain: inches forecast the morning before } } (state.dayAhead); pick and data as above.
 * Only days with both a saved forecast and stake readings count, per mountain; '' unless at least `minDays` do.
 * Verdict over all mountains together: stakes 25%+ over the forecast = "more snow than forecast"; under 60% of it
 * (settling already shaves some) = "NWS ran high"; else "about right". Quiet weeks say so in a few words.
 */
function forecastCheck(date, dayAhead, pick, data, { minDays = 5, show = 3 } = {}) {
  const week = [...Array(7)].map((_, i) => addDays(date, i - 7));
  const rows = [];
  for (const [name, id] of Object.entries(pick)) {
    const snwd = data[id] && data[id].SNWD;
    const used = week.filter(d => dayAhead && dayAhead[d] && dayAhead[d][name] != null && depthRise(snwd, d) != null);
    if (used.length < minDays) continue;
    rows.push({ name, fc: used.reduce((a, d) => a + dayAhead[d][name], 0), got: used.reduce((a, d) => a + depthRise(snwd, d), 0) });
  }
  if (!rows.length) return '';
  const label = `*Forecast check, ${md(week[0])}–${week[0].slice(5, 7) === week[6].slice(5, 7) ? +week[6].slice(8) : md(week[6])}:* `;
  const fc = rows.reduce((a, r) => a + r.fc, 0), got = rows.reduce((a, r) => a + r.got, 0);
  const real = rows.filter(r => r.fc >= 2 || r.got >= 2);
  if (!real.length) return label + 'a quiet week, as forecast';
  const verdict = got >= fc * 1.25 ? 'more snow fell than NWS forecast' : got < fc * 0.6 ? 'NWS ran high' : 'NWS was about right';
  const shown = real.sort((a, b) => Math.max(b.fc, b.got) - Math.max(a.fc, a.got)).slice(0, show)
    .map((r, i) => `${r.name} ${Math.round(r.fc)}"${i ? '' : ' forecast'} → ${Math.round(r.got)}"${i ? '' : ' fell'}`);
  return `${label}${verdict} – ${shown.join(' · ')}`;
}

/** Save the forecast for tomorrow's ski day (the first one made, from the morning report) and drop entries older than
 *  two weeks. fc: { mountain: { day: inches } }. Mutates and returns dayAhead. */
function remember(dayAhead, date, fc, rnd = x => Math.round(x * 10) / 10) {
  const out = dayAhead || {}, tomorrow = addDays(date, 1);
  const names = Object.keys(fc);
  if (names.length && !out[tomorrow]) out[tomorrow] = Object.fromEntries(names.map(n => [n, rnd(fc[n][tomorrow] || 0)]));
  for (const d of Object.keys(out)) if (d < addDays(date, -14)) delete out[d];
  return out;
}

module.exports = { byStation, stationRows, snowpackGap, num, snowpack, snowpackLine, depthRise, forecastCheck, remember, addDays };
