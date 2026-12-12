// The full snow report text (morning post / --report). Pure: report.js hands it the numbers, tests check the text.
'use strict';
const rnd = x => Math.round(x * 10) / 10;
const nice = dateStr => new Date(dateStr + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayName = dateStr => nice(dateStr).slice(0, 3);
const addDays = (dateStr, n) => { const d = new Date(dateStr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/**
 * date: today (YYYY-MM-DD); days: the 7 ski days shown; names: mountains in config order;
 * fc: { name: { day: inches } } (mountains whose forecast failed are simply missing); obs: { name: { newSnow, threeDay } };
 * extra: name → '' or 'base 18"'; sat/sun: the coming weekend; errors: ['Copper forecast: 503 …', …].
 * Overnight snow is shown only where the stake rose (a row of "+0"" is noise); the 3-day rise only where 1"+ of it fell
 * before last night, so a storm that ended a day or two ago still shows where the fresh snow is.
 * prev: the forecast the last report showed ({ date, fc: { name: { day: inches } } }, see snapshot()), or null.
 * wx: { name: { day: { lo, hi, gust, snowMm, liquidMm } } } (snow.dayWeather) – adds temperature, wind and snow
 * quality to the best day and the weekend pick. warnings: ready-made NWS warning lines (alerts.lines), shown up top.
 * season: ready-made season lines (season.js: snowpack vs normal, Monday's forecast check), between the rows and the summary.
 * weekend: the ready-made "This weekend" section (weekend.js, Thursday and Friday), its own part just above the summary;
 * when there is one it takes the place of the one-line weekend pick.
 * today: the ready-made "Today" line (today.js: where the fresh snow is right now, and the day's conditions there),
 * first in the summary; report.js leaves it out once lifts are about to close.
 * Mountains are listed most snow first; any with under `dryUnder` inches all week share one line at the end, and
 * days of `boldAt`+ inches are bold so the storm days stand out. Below them: the best single day to go, the weekend
 * pick, and how the forecast moved since the last report (mountains up or down `trendAt`+ inches for the same days).
 */
function snowReport(opts) { return snowReportParts(opts).join('\n'); }

/** The same report as parts, in order – [header with any warnings, one row per mountain…, season lines, this weekend, summary] – so a report too
 *  long for one Discord message splits between rows and never inside the summary (discord.js). */
function snowReportParts({ date, days, names, fc, obs = {}, extra = () => '', sat, sun, errors = [], boldAt = 3, dryUnder = 1, prev = null, trendAt = 2, wx = {}, warnings = [], season = [], weekend = '', today = '' }) {
  const rows = names.filter(n => fc[n]).map(n => {
    const per = days.map(d => fc[n][d] || 0);
    return { n, per, total: per.reduce((a, b) => a + b, 0), wk: (fc[n][sat] || 0) + (fc[n][sun] || 0), overnight: obs[n] ? obs[n].newSnow : null, threeDay: obs[n] && obs[n].threeDay != null ? obs[n].threeDay : null, extra: extra(n) };
  }).sort((a, b) => b.total - a.total);   // stable: ties keep config order
  // "+0"" is just noise; the 3-day rise only when 1"+ of it fell before last night (else it says the same as overnight)
  const tail = r => [rnd(r.overnight) > 0 ? `overnight +${rnd(r.overnight)}"` : '', r.threeDay - (r.overnight || 0) >= 1 ? `3 days +${rnd(r.threeDay)}"` : '', r.extra].filter(Boolean);
  const snowy = rows.filter(r => r.total >= dryUnder), dry = rows.filter(r => r.total < dryUnder);
  const lines = snowy.map(r => `*${r.n}* ${rnd(r.total)}" – ${days.map((d, i) => `${dayName(d)} ${r.per[i] >= boldAt ? `*${rnd(r.per[i])}*` : rnd(r.per[i])}`).join(' · ')}${tail(r).map(t => ` | ${t}`).join('')}`);
  if (dry.length) lines.push(`*Little or no snow (under ${dryUnder}" in 7 days):* ${dry.map(r => tail(r).length ? `${r.n} (${tail(r).join(', ')})` : r.n).join(' · ')}`);
  if (!rows.length) lines.push('_No forecasts could be read this time._');
  const best = [...rows].sort((a, b) => b.wk - a.wk)[0];
  const cond = (n, ds) => { const c = conditions(mergeWx(ds.map(d => wx[n] && wx[n][d]))); return c ? ` · ${c}` : ''; };
  const pick = best && best.wk >= dryUnder ? `${best.n} ${rnd(best.wk)}" Sat+Sun${cond(best.n, [sat, sun])}` : rows.length ? `no real snow forecast for ${nice(sat)}–${dayName(sun)}` : '–';
  const b = bestDay(rows, days, boldAt), top = b && b.text + cond(b.n, [b.d]);
  const trend = sinceLast(rows, days, fc, prev, date, trendAt);
  const head = [`❄️ *Snow report – ${nice(date)}*`, '_Inches per ski day (NWS forecast, 6 PM to 6 PM), most snow first · overnight / 3 days = rise at the nearest SNOTEL stake · base / summit = what the resort reports_', ...warnings];
  const foot = [today, top ? `*Best day to go:* ${top}` : '', weekend ? '' : `*Weekend pick:* ${pick}`, trend, errors.length ? `(couldn't read: ${errors.map(e => e.split(':')[0]).join(', ')})` : ''].filter(Boolean);
  return [head.join('\n'), ...lines, season.filter(Boolean).join('\n'), weekend, foot.join('\n')].filter(Boolean);
}

/** The single snowiest ski day anywhere this week: { d, n, text: 'Thu, Dec 17 – Steamboat 9" (also Copper 6")' },
 *  or null if no day reaches `boldAt` inches. Ties go to the earlier day, then to the mountain listed first. */
function bestDay(rows, days, boldAt) {
  let best = null;
  days.forEach((d, i) => rows.forEach(r => { if (r.per[i] >= boldAt && (!best || r.per[i] > best.v + 0.05)) best = { d, i, v: r.per[i], n: r.n }; }));
  if (!best) return null;
  const also = rows.filter(r => r.n !== best.n && r.per[best.i] >= boldAt).sort((a, b) => b.per[best.i] - a.per[best.i]).slice(0, 2);
  return { d: best.d, n: best.n, text: `${nice(best.d)} – ${best.n} ${Math.round(best.v)}"${also.length ? ` (also ${also.map(r => `${r.n} ${Math.round(r.per[best.i])}"`).join(', ')})` : ''}` };
}

/** Several days' weather (snow.dayWeather entries, some missing) as one: coldest low, warmest high, strongest gust,
 *  total snow and water. null if there is none. */
function mergeWx(list) {
  const ws = list.filter(Boolean);
  if (!ws.length) return null;
  const pick = (k, f) => { const v = ws.map(w => w[k]).filter(x => x != null); return v.length ? f(...v) : undefined; };
  return { lo: pick('lo', Math.min), hi: pick('hi', Math.max), gust: pick('gust', Math.max), snowMm: pick('snowMm', (...v) => v.reduce((a, b) => a + b, 0)), liquidMm: pick('liquidMm', (...v) => v.reduce((a, b) => a + b, 0)) };
}

/** What a skier wants to know beyond the inches, from the NWS grid, in lift hours: '12–18°F, gusts 25 mph, light
 *  dry snow'. Gusts of `holdAt`+ mph add "lift holds likely" (lifts start stopping around 40–50 mph). Snow quality
 *  only when there is real snow (2"+): NWS's snow-to-liquid ratio 15+ = light dry snow, under 10 = heavy wet snow. */
function conditions(w, { holdAt = 45 } = {}) {
  if (!w) return '';
  const out = [];
  if (w.lo != null && w.hi != null) { const lo = Math.round(w.lo), hi = Math.round(w.hi); out.push(lo === hi ? `${hi}°F` : `${lo}–${hi}°F`); }
  if (w.gust != null) { const g = Math.round(w.gust); out.push(g >= holdAt ? `gusts ${g} mph (lift holds likely)` : g >= 10 ? `gusts ${g} mph` : 'calm'); }
  if (w.snowMm >= 2 * 25.4 && w.liquidMm > 0) { const slr = w.snowMm / w.liquidMm; if (slr >= 15) out.push('light dry snow'); else if (slr < 10) out.push('heavy wet snow'); }
  return out.join(', ');
}

/** How each mountain's forecast changed since the last report, over the days both reports cover. '' when there is no
 *  usable earlier report (none, from the future, or over 3 days old). */
function sinceLast(rows, days, fc, prev, date, trendAt) {
  if (!prev || !prev.fc || !prev.date || prev.date > date || addDays(prev.date, 3) < date) return '';
  const when = prev.date === date ? 'the last report' : prev.date === addDays(date, -1) ? 'yesterday' : nice(prev.date);
  const moved = rows.filter(r => prev.fc[r.n]).map(r => {
    const shared = days.filter(d => prev.fc[r.n][d] != null);
    return { n: r.n, delta: shared.reduce((a, d) => a + (fc[r.n][d] || 0) - prev.fc[r.n][d], 0), shared: shared.length };
  }).filter(x => x.shared);
  if (!moved.length) return '';
  const big = moved.filter(x => Math.abs(x.delta) >= trendAt).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const label = `*Since ${when}:* `;
  if (!big.length) return label + 'forecast about the same';
  const shown = big.slice(0, 5).map(x => `${x.n} ${x.delta > 0 ? '↑' : '↓'}${Math.round(Math.abs(x.delta))}"`);
  return label + shown.join(' · ') + (big.length > 5 ? ` · +${big.length - 5} more` : '');
}

/** What to keep in state so the next report can say what changed: { date, fc: { name: { day: inches (0.1) } } }. */
function snapshot(date, days, names, fc) {
  const out = {};
  for (const n of names) if (fc[n]) out[n] = Object.fromEntries(days.map(d => [d, rnd(fc[n][d] || 0)]));
  return { date, fc: out };
}

module.exports = { snowReport, snowReportParts, snapshot, conditions, mergeWx, nice, rnd };
