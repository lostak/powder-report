// Evening heads-up: "powder tomorrow" the night before, so there's time to plan (alarm, car, gear) instead of finding
// out from the 4:30 AM POWDER DAY post. Posted once per ski day on the first run from 7 PM (mountains.json
// eveningHeadsUp.from) until the forecast quiet hours start, when any mountain's NWS forecast for tomorrow's ski day
// (6 PM tonight through 6 PM tomorrow) reaches eveningHeadsUp.inches. Built only from the forecast the run already read.
// Pure: report.js hands it the numbers, tests check the text.
'use strict';
const { conditions, nice } = require('./format');
const { pickDay, holds } = require('./weekend');

/** 4.5 → '4:30 AM', 19 → '7 PM'. */
function clock(h) {
  const hh = Math.floor(h), mm = Math.round((h - hh) * 60), h12 = hh % 12 || 12;
  return `${h12}${mm ? `:${String(mm).padStart(2, '0')}` : ''} ${hh < 12 || hh === 24 ? 'AM' : 'PM'}`;
}

/**
 * The post as parts (header, then the closing line), or null when no mountain reaches `minIn` tomorrow:
 *   🌙 *Powder tomorrow – Thu, Dec 10 – Steamboat 9"*
 *   *NWS forecast, 6 PM tonight to 6 PM tomorrow:* Steamboat 9" · Winter Park 7" · Copper 4"
 *   *Conditions at Steamboat (lift hours):* 8–14°F, gusts 12 mph, light dry snow
 * and '_The snow stakes are checked overnight: if 6"+ lands, a POWDER DAY post follows around 4:30 AM._' (confirmAt:
 * the hour powder-day quiet hours end; null when there are none, and the post comes as soon as the snow is in).
 * The pick is weekend.js's: the most snow, but a mountain with gusts of 45 mph+ (lift holds likely) counts half.
 * names: mountains in config order; fc / wx: as in format.snowReportParts; show: other mountains listed (1"+ only).
 */
function headsUp({ tomorrow, names, fc, wx = {}, minIn = 6, powderDayIn = 6, confirmAt = 4.5, show = 4 }) {
  const x = pickDay(tomorrow, names, fc, wx, minIn);
  if (!x || !x.snowy) return null;
  const top = x.best.n, inch = n => Math.round(fc[n][tomorrow] || 0);
  const list = [top, ...names.filter(n => n !== top && fc[n] && inch(n) >= 1).sort((a, b) => (fc[b][tomorrow] || 0) - (fc[a][tomorrow] || 0)).slice(0, show)];
  const c = conditions(x.best.w), held = n => n !== top && !holds(x.best.w) && holds(wx[n] && wx[n][tomorrow]);   // why a snowier one isn't first
  const head = [
    `🌙 *Powder tomorrow – ${nice(tomorrow)} – ${top} ${inch(top)}"*`,
    `*NWS forecast, 6 PM tonight to 6 PM tomorrow:* ${list.map(n => `${n} ${inch(n)}"${held(n) ? ' (wind holds)' : ''}`).join(' · ')}`,
    c ? `*Conditions at ${top} (lift hours):* ${c}` : '',
  ].filter(Boolean).join('\n');
  return { top, inches: fc[top][tomorrow], parts: [head, `_The snow stakes are checked overnight: if ${powderDayIn}"+ lands, a POWDER DAY post follows ${confirmAt == null ? 'as soon as it does' : `around ${clock(confirmAt)}`}._`] };
}

module.exports = { headsUp, clock };
