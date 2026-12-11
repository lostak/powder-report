// Preloaded by report.test.js (node --require): replaces fetch with canned NWS / SNOTEL / skiresort answers.
// FAKE_SNOW_MM = mm of snow per 6-hour period for the next 8 days; FAKE_NEW_IN = inches of overnight rise at SNOTEL.
'use strict';
const mm = +process.env.FAKE_SNOW_MM || 0, rise = +process.env.FAKE_NEW_IN || 0;
const json = o => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
global.fetch = async (url) => {
  url = String(url);
  if (url.includes('api.weather.gov/points/')) return json({ properties: { forecastGridData: 'https://api.weather.gov/gridpoints/BOU/1,1' } });
  if (url.includes('api.weather.gov/gridpoints/')) {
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
  return { ok: false, status: 404, json: async () => ({}), text: async () => '' };   // skiresort.info etc.
};
