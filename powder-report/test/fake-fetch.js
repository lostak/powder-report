// Preloaded by report.test.js (node --require): replaces fetch with canned NWS / SNOTEL / skiresort answers.
// FAKE_SNOW_MM = mm of snow per 6-hour period for the next 8 days; FAKE_NEW_IN = inches of overnight rise at SNOTEL.
// FAKE_EARLIER_IN = inches that rose at SNOTEL about 2½ days ago (shows as the 3-day total, not overnight).
// FAKE_FLAKY = how many gridpoint requests answer 503 before NWS "recovers"; FAKE_DOWN = a latitude whose gridpoint
// always answers 503 (one mountain's forecast is down). A gridpoint URL containing /OLD/ answers 404 (re-mapped grid).
// The grid also carries lift-hours weather: FAKE_TEMP_C (default -8 °C), FAKE_GUST_KMH (default 20) and liquid water at
// a snow-to-liquid ratio of FAKE_SLR (default 12). NWS alerts: FAKE_NWS_ALERT = an event name active at every mountain
// (e.g. 'Winter Storm Warning'), FAKE_NWS_ALERT_AT = only at this latitude; it runs from FAKE_NWS_ALERT_ONSET_H hours from now
// (default: no onset, already on) to FAKE_NWS_ALERT_ENDS_H hours from now (default 24); FAKE_ALERTS_DOWN=1 makes the alerts API 503.
// Discord: posts to https://discord.test/… are appended (one JSON line each) to FAKE_POST_LOG. FAKE_DISCORD_FAIL =
// how many posts answer FAKE_DISCORD_STATUS (default 503, with Retry-After: 0) before Discord recovers; 'always' never recovers.
// FAKE_DISCORD_FAIL_MATCH = a regex: posts whose content matches it always fail that way (one bad message of a split post).
// SNOTEL daily (snowpack / forecast check): snow water FAKE_SWE (default 4") against a median of FAKE_SWE_MEDIAN (default
// 5"), snow depth rising FAKE_DAILY_RISE inches a day (default 0) over the last 10 days; FAKE_DAILY_DOWN=1 makes it 503.
// FAKE_DAILY_SHAPE varies the answer's shape: 'bare' = one row object (not an array) with numbers as strings, 'wrapped' =
// { data: [rows] }, 'nomedian' = the documented array but no median field on any value.
// FAKE_NOW pins the clock (fake-clock.js): every canned answer above is laid out from that "now", as report.js sees it.
'use strict';
require('./fake-clock');
const fs = require('fs');
const mm = +process.env.FAKE_SNOW_MM || 0, rise = +process.env.FAKE_NEW_IN || 0;
let flaky = +process.env.FAKE_FLAKY || 0;
const down = process.env.FAKE_DOWN || '';
const discordFail = process.env.FAKE_DISCORD_FAIL === 'always' ? Infinity : +process.env.FAKE_DISCORD_FAIL || 0;
let discordCalls = 0;
const fail = status => ({ ok: false, status, json: async () => ({}), text: async () => '' });
const json = o => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
global.fetch = async (url, opts = {}) => {
  url = String(url);
  if (url.startsWith('https://discord.test/')) {
    const n = ++discordCalls, match = process.env.FAKE_DISCORD_FAIL_MATCH;
    const failed = n <= discordFail || (!!match && new RegExp(match).test(JSON.parse(opts.body).content)), status = failed ? +process.env.FAKE_DISCORD_STATUS || 503 : 204;
    if (process.env.FAKE_POST_LOG) fs.appendFileSync(process.env.FAKE_POST_LOG, JSON.stringify({ status, content: JSON.parse(opts.body).content }) + '\n');
    return { ok: !failed, status, headers: new Map([['retry-after', '0']]), json: async () => ({}), text: async () => '' };
  }
  if (url.includes('api.weather.gov/alerts/active')) {
    if (process.env.FAKE_ALERTS_DOWN) return fail(503);
    const ev = process.env.FAKE_NWS_ALERT, at = process.env.FAKE_NWS_ALERT_AT;
    const here = ev && (!at || url.includes('point=' + at + ','));
    const hrs = h => new Date(Date.now() + h * 3600e3).toISOString(), on = process.env.FAKE_NWS_ALERT_ONSET_H, end = process.env.FAKE_NWS_ALERT_ENDS_H;
    return json({ type: 'FeatureCollection', features: here ? [{ properties: { status: 'Actual', messageType: 'Alert', event: ev, onset: on != null ? hrs(+on) : undefined, ends: hrs(end != null ? +end : 24) } },
      { properties: { status: 'Actual', messageType: 'Alert', event: 'Air Quality Alert', ends: null } }] : [] });
  }
  if (url.includes('api.weather.gov/points/')) return json({ properties: { forecastGridData: 'https://api.weather.gov/gridpoints/BOU/' + url.split('/points/')[1] } });
  if (url.includes('api.weather.gov/gridpoints/')) {
    if (url.includes('/OLD/')) return fail(404);
    if (down && url.includes('/' + down + ',')) return fail(503);
    if (flaky > 0) { flaky--; return fail(503); }
    const t0 = Math.floor(Date.now() / 216e5) * 216e5;
    const values = [...Array(32)].map((_, i) => ({ validTime: new Date(t0 + i * 216e5).toISOString().slice(0, 19) + '+00:00/PT6H', value: mm }));
    const layer = (uom, v) => ({ uom, values: values.map(x => ({ validTime: x.validTime, value: v })) });
    const slr = +process.env.FAKE_SLR || 12;
    return json({ properties: { snowfallAmount: { uom: 'wmoUnit:mm', values }, quantitativePrecipitation: layer('wmoUnit:mm', mm / slr),
      temperature: layer('wmoUnit:degC', process.env.FAKE_TEMP_C != null ? +process.env.FAKE_TEMP_C : -8), windGust: layer('wmoUnit:km_h-1', +process.env.FAKE_GUST_KMH || 20) } });
  }
  if (url.includes('/stations?')) return json([{ stationTriplet: '335:CO:SNTL', name: 'Berthoud Summit', latitude: 39.80, longitude: -105.78, elevation: 11300 }]);
  if (url.includes('/data?') && url.includes('duration=DAILY')) {
    if (process.env.FAKE_DAILY_DOWN) return fail(503);
    const swe = process.env.FAKE_SWE != null ? +process.env.FAKE_SWE : 4, med = +process.env.FAKE_SWE_MEDIAN || 5, rise = +process.env.FAKE_DAILY_RISE || 0;
    const day = i => new Date(Date.now() - (9 - i) * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Denver' });
    const shape = process.env.FAKE_DAILY_SHAPE || '', str = x => shape === 'bare' ? String(x) : x;
    const series = (code, f) => ({ stationElement: { elementCode: code, durationName: 'DAILY' }, values: [...Array(10)].map((_, i) => ({ date: day(i), ...f(i) })) });
    const row = { stationTriplet: '335:CO:SNTL', data: [series('WTEQ', () => shape === 'nomedian' ? { value: swe } : { value: str(swe), median: str(med) }), series('SNWD', i => ({ value: str(20 + i * rise), median: null }))] };
    return json(shape === 'bare' ? row : shape === 'wrapped' ? { data: [row] } : [row]);
  }
  if (url.includes('/data?')) {
    const end = Date.now(), f = t => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
    // 80 hourly readings (report.js asks for 96 h; the live API answers from the station's local time, so less): FAKE_EARLIER_IN fell about 2½ days ago (inside the last 72 h, before last night), FAKE_NEW_IN in the last day
    const earlier = +process.env.FAKE_EARLIER_IN || 0;
    const values = [...Array(80)].map((_, i) => ({ date: f(end - (79 - i) * 3600e3), value: 40 + (i >= 20 ? earlier : 0) + (i >= 56 ? rise : 0) }));
    return json([{ stationTriplet: '335:CO:SNTL', data: [{ values }] }]);
  }
  return fail(404);   // skiresort.info etc.
};
