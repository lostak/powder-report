// NWS warnings for the report (alerts.js): which alerts count, how they group, and the report lines.
'use strict';
const test = require('node:test'), assert = require('node:assert'), A = require('../alerts');

const M = [{ name: 'Alpha', lat: 39.1, lng: -105.1 }, { name: 'Bravo', lat: 39.2, lng: -105.2 }, { name: 'Charlie', lat: 39.3, lng: -105.3 }];
const alert = (event, ends, extra = {}) => ({ properties: { status: 'Actual', messageType: 'Alert', event, ends, ...extra } });
const fakeGet = byLat => async url => {
  const lat = url.match(/point=([\d.]+),/)[1];
  if (byLat[lat] instanceof Error) throw byLat[lat];
  return { type: 'FeatureCollection', features: byLat[lat] || [] };
};

test('active: ski-relevant alerts only, one entry per kind over all its mountains, most important first', async () => {
  const urls = [];
  const get = fakeGet({
    '39.1': [alert('Wind Advisory', '2026-12-12T03:00:00-07:00'), alert('Winter Storm Warning', '2026-12-13T05:00:00-07:00', { onset: '2026-12-12T11:00:00-07:00' }), alert('Air Quality Alert', null)],
    '39.2': [alert('Winter Storm Warning', '2026-12-13T11:00:00-07:00', { onset: '2026-12-12T05:00:00-07:00' }), alert('Winter Storm Warning', null, { status: 'Test' }), alert('Avalanche Warning', null, { messageType: 'Cancel' })],
    '39.3': [alert('Winter Storm Watch', '2026-12-14T05:00:00-07:00'), alert('Avalanche Warning', null, { ends: null, expires: '2026-12-12T17:00:00-07:00', effective: '2026-12-11T17:00:00-07:00' })],
  });
  const { list, failed } = await A.active(M, url => { urls.push(url); return get(url); });
  assert.deepStrictEqual(urls, ['https://api.weather.gov/alerts/active?point=39.1,-105.1', 'https://api.weather.gov/alerts/active?point=39.2,-105.2', 'https://api.weather.gov/alerts/active?point=39.3,-105.3']);
  assert.deepStrictEqual(failed, []);
  assert.deepStrictEqual(list, [
    { event: 'Winter Storm Warning', onset: '2026-12-12T05:00:00-07:00', ends: '2026-12-13T11:00:00-07:00', names: ['Alpha', 'Bravo'] },   // two offices → the earlier start, the later end
    { event: 'Winter Storm Watch', onset: null, ends: '2026-12-14T05:00:00-07:00', names: ['Charlie'] },
    { event: 'Avalanche Warning', onset: '2026-12-11T17:00:00-07:00', ends: '2026-12-12T17:00:00-07:00', names: ['Charlie'] },   // no "ends": its expiry; no "onset": when it took effect
    { event: 'Wind Advisory', onset: null, ends: '2026-12-12T03:00:00-07:00', names: ['Alpha'] },
  ]);
});

test('active: a mountain whose alerts can\'t be read is reported, the rest still come through', async () => {
  const { list, failed } = await A.active(M, fakeGet({ '39.1': new Error('503 https://api.weather.gov/alerts (after 3 tries)'), '39.3': [alert('High Wind Warning', null)] }));
  assert.deepStrictEqual(failed, [{ name: 'Alpha', error: '503 https://api.weather.gov/alerts (after 3 tries)' }]);
  assert.deepStrictEqual(list, [{ event: 'High Wind Warning', onset: null, ends: null, names: ['Charlie'] }]);
});

test('lines: end time in Mountain time, "all your mountains", what it means for the day, at most 3', () => {
  const list = [
    { event: 'Blizzard Warning', ends: '2026-12-13T12:00:00Z', names: ['Alpha', 'Bravo', 'Charlie'] },
    { event: 'Avalanche Warning', ends: '2026-12-12T00:30:00Z', names: ['Bravo'] },
    { event: 'High Wind Warning', ends: null, names: ['Alpha', 'Charlie'] },
    { event: 'Extreme Cold Warning', ends: null, names: ['Alpha'] },
    { event: 'Winter Weather Advisory', ends: null, names: ['Alpha'] },
  ];
  assert.deepStrictEqual(A.lines(list, { allNames: ['Alpha', 'Bravo', 'Charlie'] }), [
    '⚠️ *Blizzard Warning* until Sun 5 AM – all your mountains: roads may close, check cotrip.org',
    '⚠️ *Avalanche Warning* until Fri 5:30 PM – Bravo: stay out of avalanche terrain',
    '⚠️ *High Wind Warning* – Alpha, Charlie: lift wind holds likely',
    '⚠️ +2 more NWS alerts (weather.gov)',
  ]);
  assert.deepStrictEqual(A.lines([list[3], list[4]], { allNames: ['Alpha'] }), [
    '⚠️ *Extreme Cold Warning* – Alpha: frostbite cold, cover skin',
    '⚠️ *Winter Weather Advisory* – Alpha: slick roads, check cotrip.org',
  ], 'a single mountain is named, not "all your mountains"');
  assert.deepStrictEqual(A.lines([]), []);
});
