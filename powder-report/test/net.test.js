// Retry behavior of net.js getJSON, with a scripted fetch and no real waiting.
'use strict';
const test = require('node:test'), assert = require('node:assert'), Net = require('../net');

function script(...answers) {   // each answer: a status number, 'throw', or 'timeout'
  const calls = [];
  global.fetch = async (url, opts) => {
    calls.push(url);
    const a = answers[Math.min(calls.length - 1, answers.length - 1)];
    if (a === 'throw') throw new TypeError('fetch failed');
    if (a === 'timeout') throw Object.assign(new Error('aborted'), { name: 'TimeoutError' });
    return { ok: a < 400, status: a, json: async () => ({ n: calls.length }) };
  };
  return calls;
}
const waits = [], opts = { baseMs: 100, sleep: async ms => { waits.push(ms); } };

test('a 503 then success: retried, backoff 100 ms', async () => {
  waits.length = 0;
  const calls = script(503, 200);
  assert.deepStrictEqual(await Net.getJSON('https://x/a', opts), { n: 2 });
  assert.strictEqual(calls.length, 2);
  assert.deepStrictEqual(waits, [100]);
});

test('network errors and timeouts are retried too', async () => {
  script('throw', 'timeout', 200);
  assert.deepStrictEqual(await Net.getJSON('https://x/b', opts), { n: 3 });
});

test('gives up after 3 tries with the last status, backoff 100 then 300 ms', async () => {
  waits.length = 0;
  const calls = script(500, 502, 503);
  await assert.rejects(Net.getJSON('https://x/c', opts), e => e.status === 503 && /^503 https:\/\/x\/c \(after 3 tries\)$/.test(e.message));
  assert.strictEqual(calls.length, 3);
  assert.deepStrictEqual(waits, [100, 300]);
});

test('a 404 fails at once (not worth retrying), 429 is retried', async () => {
  const calls = script(404);
  await assert.rejects(Net.getJSON('https://x/d', opts), e => e.status === 404 && e.message === '404 https://x/d');
  assert.strictEqual(calls.length, 1);
  script(429, 200);
  assert.deepStrictEqual(await Net.getJSON('https://x/e', opts), { n: 2 });
});

test('a timeout that never clears reads as "timeout", status 0', async () => {
  script('timeout');
  await assert.rejects(Net.getJSON('https://x/f', opts), e => e.status === 0 && /^timeout https:\/\/x\/f \(after 3 tries\)$/.test(e.message));
});
