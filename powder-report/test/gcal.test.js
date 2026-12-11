// gcal.js against a scripted Google (token + Calendar API): retries, and a retried insert never duplicates an event.
'use strict';
const test = require('node:test'), assert = require('node:assert'), crypto = require('crypto');
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.GCAL_SA_KEY = JSON.stringify({ client_email: 'demo@example.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
process.env.GCAL_CALENDAR_ID = 'demo-calendar@example.com';
process.env.RETRY_BASE_MS = '0';
const gcal = require('../gcal');

const ok = (o, status = 200) => ({ ok: true, status, headers: new Map(), json: async () => o });
const fail = (status, message = '') => ({ ok: false, status, headers: new Map(), json: async () => ({ error: { message } }) });
/** handler(req) → response for calendar calls; the token call always succeeds. Returns the calendar requests seen. */
function google(handler) {
  const calls = [];
  global.fetch = async (url, opts = {}) => {
    url = String(url);
    if (url.startsWith('https://oauth2.googleapis.com/token')) return ok({ access_token: 'tok', expires_in: 3600 });
    const req = { url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null };
    calls.push(req);
    return handler(req, calls.length);
  };
  return calls;
}

test('ready with a service-account key and calendar id', () => assert.strictEqual(gcal.ready, true));

test('a Calendar 503 is retried', async () => {
  const calls = google((req, n) => n === 1 ? fail(503) : ok({ items: [{ summary: 'Personal: life settings' }] }));
  const ev = await gcal.findByTitle('Personal: life settings', 'life settings');
  assert.strictEqual(ev.summary, 'Personal: life settings');
  assert.strictEqual(calls.length, 2);
});

test('insert sends its own event id; a retry after a saved-but-5xx insert returns the event instead of duplicating', async () => {
  const saved = new Map();
  const calls = google(req => {
    if (req.method === 'POST') {
      if (saved.has(req.body.id)) return fail(409, 'The requested identifier already exists.');
      saved.set(req.body.id, { id: req.body.id, summary: req.body.summary });
      return fail(503);   // Google saved it but the answer was lost
    }
    const id = decodeURIComponent(req.url.split('/events/')[1]);
    return saved.has(id) ? ok(saved.get(id)) : fail(404);
  });
  const ev = await gcal.insert({ summary: 'Personal: powder day – Demo 9" overnight', description: 'demo' });
  assert.strictEqual(saved.size, 1, 'one event, not two');
  assert.match(ev.id, /^[0-9a-f]{32}$/);
  assert.strictEqual(ev.summary, 'Personal: powder day – Demo 9" overnight');
  assert.deepStrictEqual(calls.map(c => c.method), ['POST', 'POST', 'GET']);
});

test('a 4xx is not retried and carries Google\'s message', async () => {
  const calls = google(() => fail(403, 'Forbidden: calendar not shared'));
  await assert.rejects(gcal.get('abc'), /Calendar GET \/events\/abc: 403 Forbidden: calendar not shared/);
  assert.strictEqual(calls.length, 1);
});
