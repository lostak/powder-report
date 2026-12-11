// Preloaded by report.test.js (node --require): replaces fetch with canned NWS / SNOTEL / skiresort answers.
// FAKE_SNOW_MM = mm of snow per 6-hour period for the next 8 days; FAKE_NEW_IN = inches of overnight rise at SNOTEL.
// FAKE_FLAKY = how many gridpoint requests answer 503 before NWS "recovers"; FAKE_DOWN = a latitude whose gridpoint
// always answers 503 (one mountain's forecast is down). A gridpoint URL containing /OLD/ answers 404 (re-mapped grid).
'use strict';
const mm = +process.env.FAKE_SNOW_MM || 0, rise = +process.env.FAKE_NEW_IN || 0;
let flaky = +process.env.FAKE_FLAKY || 0;
const down = process.env.FAKE_DOWN || '';
const fail = status => ({ ok: false, status, json: async () => ({}), text: async () => '' });
const json = o => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
global.fetch = async (url) => {
  url = String(url);
  if (url.includes('api.weather.gov/points/')) return json({ properties: { forecastGridData: 'https://api.weather.gov/gridpoints/BOU/' + url.split('/points/')[1] } });
  if (url.includes('api.weather.gov/gridpoints/')) {
    if (url.includes('/OLD/')) return fail(404);
    if (down && url.includes('/' + down + ',')) return fail(503);
    if (flaky > 0) { flaky--; return fail(503); }
    const t0 = Math.floor(Date.now() / 216e5) * 216e5;
    const values = [...Array(32)].map((_, i) => ({ validTime: new Date(t0 + i * 216e5).toISOString().slice(0, 19) + '+00:00/PT6H', value: mm }));
    return json({ properties: { snowfallAmount: { values } } });
  }
  if (url.includes('/stations?')) return json([{ stationTriplet: '335:CO:SNTL', name: 'Berthoud Summit', latitude: 39.80, longitude: -105.78, elevation: 11300 }]);
  if (url.includes('/data?')) {
    const end = Date.now(), f = t => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
    const values = [...Array(30)].map((_, i) => ({ date: f(end - (29 - i) * 3600e3), value: 40 + (i >= 6 ? rise : 0) }));
    return json([{ stationTriplet: '335:CO:SNTL', data: [{ values }] }]);
  }
  return fail(404);   // skiresort.info etc.
};
