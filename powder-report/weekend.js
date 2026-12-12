// "This weekend" for the Thursday and Friday reports (mountains.json weekendOutlookDays): Saturday and Sunday in a few
// lines – the best mountain each day with its snow, temperature, wind and snow quality, any NWS warning that reaches
// into the weekend, and a one-line verdict. Built only from what the report already has (the NWS grid forecast and the
// active-alerts list), so it costs no extra requests. Pure: report.js hands it the numbers, tests check the text.
'use strict';
const { conditions, nice } = require('./format');
const { localParts, addDays } = require('./snow');
const { until } = require('./alerts');

const HOLD = 45;   // mph: gusts that put lifts on wind hold (as format.conditions)
const holds = w => !!w && w.gust != null && Math.round(w.gust) >= HOLD;
const longDay = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });

/** A point forecast as the spread it usually lands in 2–3 days out (±20%): 7.5 → '6–9"'. Small amounts stay one number. */
function range(v) {
  const lo = Math.round(v * 0.8), hi = Math.round(v * 1.2);
  return lo === hi ? `${Math.round(v)}"` : `${lo}–${hi}"`;
}

/** Snow wins, but a mountain on wind hold is worth half its inches (you may not get up the hill to ski them). */
const score = r => r.v * (holds(r.w) ? 0.5 : 1);
/** For days with no real snow anywhere: no wind hold first, then the least wind, then the warmest. */
const byFeel = (a, b) => holds(a.w) - holds(b.w) || ((a.w && a.w.gust) ?? Infinity) - ((b.w && b.w.gust) ?? Infinity) || ((b.w && b.w.hi) ?? -Infinity) - ((a.w && a.w.hi) ?? -Infinity);

/** One weekend day → { d, best: { n, v, w }, also: [...], snowy } or null when no mountain has a forecast. */
function day(d, names, fc, wx, minIn) {
  const rows = names.filter(n => fc[n]).map(n => ({ n, v: fc[n][d] || 0, w: wx[n] && wx[n][d] }));
  if (!rows.length) return null;
  const snowy = rows.filter(r => r.v >= minIn);
  if (!snowy.length) return { d, best: [...rows].sort(byFeel)[0], also: [], snowy: false };
  const ranked = [...snowy].sort((a, b) => score(b) - score(a));   // stable: ties keep config order
  return { d, best: ranked[0], also: ranked.slice(1).sort((a, b) => b.v - a.v).slice(0, 2), snowy: true };
}

const localKey = (iso, TZ) => { const p = localParts(new Date(iso), TZ); return `${p.date} ${String(Math.floor(p.hour)).padStart(2, '0')}`; };

/** NWS alerts (alerts.active's list) that are on at some point between Friday 6 PM (Saturday's ski day starts) and
 *  Sunday 4 PM (lifts close): '⚠️ *Weekend warnings:* Winter Storm Warning until Sat 5 PM (Steamboat, Winter Park) · …'.
 *  An alert not yet started says when it starts. '' when none reach the weekend. */
function warningLine(alerts, sat, sun, { TZ, now, allNames, max = 3 }) {
  const from = `${addDays(sat, -1)} 18`, to = `${sun} 16`;
  const on = (alerts || []).filter(a => (!a.ends || localKey(a.ends, TZ) >= from) && (!a.onset || localKey(a.onset, TZ) < to));
  if (!on.length) return '';
  const when = a => {
    const starts = a.onset && Date.parse(a.onset) > now ? until(a.onset, TZ) : '';
    return starts && a.ends ? ` ${starts}–${until(a.ends, TZ)}` : starts ? ` from ${starts}` : a.ends ? ` until ${until(a.ends, TZ)}` : '';
  };
  const where = a => allNames.length > 1 && allNames.every(n => a.names.includes(n)) ? 'all your mountains' : a.names.join(', ');
  const shown = on.slice(0, max).map(a => `${a.event}${when(a)} (${where(a)})`);
  return `⚠️ *Weekend warnings:* ${shown.join(' · ')}${on.length > max ? ` · +${on.length - max} more` : ''}`;
}

/**
 * The section, one part (a few lines, so a split report never tears it):
 *   *This weekend – Sat, Dec 19 & Sun, Dec 20*
 *   *Sat:* Steamboat 6–9" · 8–14°F, gusts 12 mph, light dry snow · also Winter Park 5", Copper 4"
 *   *Sun:* little or no snow – calmest: Copper 18–25°F, calm
 *   ⚠️ *Weekend warnings:* Winter Storm Warning until Sat 5 PM (Steamboat, Winter Park)
 *   *Verdict:* Saturday at Steamboat looks best: 6–9", light dry snow
 * sat/sun: the weekend's ski days; names: mountains in config order; fc / wx: as in format.snowReportParts;
 * alerts: alerts.active's list (or []); now: ms, to tell an alert that hasn't started yet. '' when nothing was forecast.
 */
function section({ sat, sun, names, fc, wx = {}, alerts = [], TZ = 'America/Denver', now = Date.now(), minIn = 1 }) {
  const days = [sat, sun].map(d => day(d, names, fc, wx, minIn)).filter(Boolean);
  if (!days.length) return '';
  const feel = w => conditions(w);
  const dayLine = x => {
    const c = feel(x.best.w), label = `*${nice(x.d).slice(0, 3)}:* `;
    if (!x.snowy) return label + `little or no snow${c ? ` – calmest: ${x.best.n} ${c}` : ''}`;
    return label + [`${x.best.n} ${range(x.best.v)}`, c, x.also.length ? `also ${x.also.map(r => `${r.n} ${Math.round(r.v)}"${holds(r.w) ? ' (wind holds)' : ''}`).join(', ')}` : ''].filter(Boolean).join(' · ');
  };
  const snowy = days.filter(x => x.snowy);
  let verdict;
  if (snowy.length) {
    const pick = snowy.reduce((a, b) => score(b.best) > score(a.best) ? b : a);   // ties: Saturday
    const notes = feel(pick.best.w).split(', ').filter(p => /snow|lift holds/.test(p));
    verdict = `${longDay(pick.d)} at ${pick.best.n} looks best: ${[range(pick.best.v), ...notes].join(', ')}`;
  } else {
    const pick = [...days].sort((a, b) => byFeel(a.best, b.best))[0], c = feel(pick.best.w);
    verdict = `No real snow forecast${c ? `; ${longDay(pick.d)} at ${pick.best.n} looks nicest: ${c}` : ''}`;
  }
  return [`*This weekend – ${nice(sat)} & ${nice(sun)}*`, ...days.map(dayLine), warningLine(alerts, sat, sun, { TZ, now, allNames: names }), `*Verdict:* ${verdict}`].filter(Boolean).join('\n');
}

module.exports = { section, warningLine, range, pickDay: day, holds };
