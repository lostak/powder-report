// The full snow report text (morning post / --report). Pure: report.js hands it the numbers, tests check the text.
'use strict';
const rnd = x => Math.round(x * 10) / 10;
const nice = dateStr => new Date(dateStr + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayName = dateStr => nice(dateStr).slice(0, 3);

/**
 * date: today (YYYY-MM-DD); days: the 7 ski days shown; names: mountains in config order;
 * fc: { name: { day: inches } } (mountains whose forecast failed are simply missing); obs: { name: { newSnow } };
 * extra: name → '' or 'base 18"'; sat/sun: the coming weekend; errors: ['Copper forecast: 503 …', …].
 * Mountains are listed most snow first; any with under `dryUnder` inches all week share one line at the end, and
 * days of `boldAt`+ inches are bold so the storm days stand out.
 */
function snowReport({ date, days, names, fc, obs = {}, extra = () => '', sat, sun, errors = [], boldAt = 3, dryUnder = 1 }) {
  const rows = names.filter(n => fc[n]).map(n => {
    const per = days.map(d => fc[n][d] || 0);
    return { n, per, total: per.reduce((a, b) => a + b, 0), wk: (fc[n][sat] || 0) + (fc[n][sun] || 0), overnight: obs[n] ? obs[n].newSnow : null, extra: extra(n) };
  }).sort((a, b) => b.total - a.total);   // stable: ties keep config order
  const tail = r => [r.overnight != null ? `overnight +${rnd(r.overnight)}"` : '', r.extra].filter(Boolean);
  const snowy = rows.filter(r => r.total >= dryUnder), dry = rows.filter(r => r.total < dryUnder);
  const lines = snowy.map(r => `*${r.n}* ${rnd(r.total)}" – ${days.map((d, i) => `${dayName(d)} ${r.per[i] >= boldAt ? `*${rnd(r.per[i])}*` : rnd(r.per[i])}`).join(' · ')}${tail(r).map(t => ` | ${t}`).join('')}`);
  if (dry.length) lines.push(`*Little or no snow (under ${dryUnder}" in 7 days):* ${dry.map(r => tail(r).length ? `${r.n} (${tail(r).join(', ')})` : r.n).join(' · ')}`);
  if (!rows.length) lines.push('_No forecasts could be read this time._');
  const best = [...rows].sort((a, b) => b.wk - a.wk)[0];
  const pick = best && best.wk >= dryUnder ? `${best.n} ${rnd(best.wk)}" Sat+Sun` : rows.length ? `no real snow forecast for ${nice(sat)}–${dayName(sun)}` : '–';
  return `❄️ *Snow report – ${nice(date)}*\n_Inches per ski day (NWS forecast, 6 PM to 6 PM), most snow first · overnight = nearest SNOTEL stake · base / summit = what the resort reports_\n`
    + `${lines.join('\n')}\n*Weekend pick:* ${pick}`
    + (errors.length ? `\n(couldn't read: ${errors.map(e => e.split(':')[0]).join(', ')})` : '');
}

module.exports = { snowReport, nice, rnd };
