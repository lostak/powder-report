// "Today" for the morning report: where to ski today, and why. The rest of the report looks ahead (best day this week,
// the weekend); at 6 AM the question is where the fresh snow is right now. Built only from what the run already read:
// the overnight / 3-day rise at each mountain's SNOTEL stake, the NWS snow still to fall during the day, and the
// lift-hours temperature and gusts from the same grid. Pure: report.js hands it the numbers, tests check the text.
'use strict';
const { conditions } = require('./format');
const { holds } = require('./weekend');

const IN = 25.4;
const r0 = x => Math.round(x);

/** One mountain today: { n, overnight, older, more, fresh, score, w }. overnight: last night's stake rise; older: what
 *  else rose in the last 3 days (skied over and wind-blown by now, so it counts half); more: NWS snow from 6 AM to
 *  4 PM (dayWeather's daySnowMm). A mountain on wind hold (gusts 45 mph+) counts half, as in "This weekend". */
function row(n, today, fc, obs, wx) {
  const o = obs[n] || {}, w = wx[n] && wx[n][today];
  const overnight = Math.max(0, o.newSnow || 0), older = o.threeDay != null ? Math.max(0, o.threeDay - overnight) : 0;
  const more = w && w.daySnowMm != null ? w.daySnowMm / IN : 0;
  const fresh = overnight + more, value = fresh + older / 2;
  return { n, overnight, older, threeDay: o.threeDay, more, fresh, value, score: value * (holds(w) ? 0.5 : 1), w };
}

/** No wind hold first, then the least wind, then the warmest (weekend.js's order for a dry day). */
const byFeel = (a, b) => holds(a.w) - holds(b.w) || ((a.w && a.w.gust) ?? Infinity) - ((b.w && b.w.gust) ?? Infinity) || ((b.w && b.w.hi) ?? -Infinity) - ((a.w && a.w.hi) ?? -Infinity);

/**
 * The line, or '' when there is nothing to say (no forecast and no stake reading anywhere):
 *   *Today:* Steamboat – overnight +7", 2" more by 4 PM · 8–14°F, gusts 20 mph, light dry snow · also Winter Park +9" (wind holds), Copper +4"
 *   *Today:* Copper – 3 days +8" · 18–25°F, calm            (a storm that ended yesterday: the snow is still there)
 *   *Today:* no new snow – calmest: Copper 18–25°F, calm
 * today: the ski day (YYYY-MM-DD); names: mountains in config order; fc / wx: as in format.snowReportParts;
 * obs: { name: { newSnow, threeDay } } (report.js overnightSnow). The pick is the most fresh snow (overnight + still to
 * fall, plus half of the older 3-day snow), with a wind-hold mountain at half: so when a snowier mountain isn't first,
 * it is listed with "(wind holds)" right after, and the reason is there to read. minIn: fresh inches that count as snow.
 */
function line({ today, names, fc = {}, obs = {}, wx = {}, minIn = 1, show = 2 }) {
  const rows = names.filter(n => fc[n] || obs[n]).map(n => row(n, today, fc, obs, wx));
  if (!rows.length) return '';
  const snowy = rows.filter(r => r.value >= minIn);
  if (!snowy.length) {
    const calm = [...rows].filter(r => r.w).sort(byFeel)[0], c = calm && conditions(calm.w);
    return `*Today:* no new snow${c ? ` – calmest: ${calm.n} ${c}` : ''}`;
  }
  const ranked = [...snowy].sort((a, b) => b.score - a.score);   // stable: ties keep config order
  const top = ranked[0];
  const what = [
    r0(top.overnight) >= 1 ? `overnight +${r0(top.overnight)}"` : '',
    r0(top.older) >= 1 ? `3 days +${r0(top.threeDay)}"` : '',
    r0(top.more) >= 1 ? `${r0(top.more)}" more by 4 PM` : '',
  ].filter(Boolean).join(', ') || `${r0(top.value)}" fresh`;
  // the others with 2"+ fresh, snowiest first, flagged when wind will hold their lifts (why they aren't the pick)
  const also = ranked.slice(1).filter(r => r0(r.fresh + r.older) >= 2).sort((a, b) => b.value - a.value).slice(0, show)
    .map(r => `${r.n} +${r0(r.fresh + r.older)}"${holds(r.w) && !holds(top.w) ? ' (wind holds)' : ''}`);
  return `*Today:* ${[`${top.n} – ${what}`, conditions(top.w), also.length ? `also ${also.join(', ')}` : ''].filter(Boolean).join(' · ')}`;
}

module.exports = { line, row };
