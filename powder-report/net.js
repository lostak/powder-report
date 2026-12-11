// JSON fetch with retries. The public weather APIs hiccup a few times a day (NWS answers 500/502/503, SNOTEL times
// out); one bad answer shouldn't drop a mountain from an alert or the morning report.
'use strict';
const sleepMs = ms => new Promise(r => setTimeout(r, ms));
const retryable = status => status === 429 || status >= 500;

/** GET url as JSON. Retries network errors, timeouts, 429 and 5xx (tries in all, backoff baseMs, 3×baseMs, …).
 *  A 4xx other than 429 fails at once. The thrown error carries .status (0 for network errors / timeouts). */
async function getJSON(url, { headers = {}, tries = 3, baseMs = process.env.RETRY_BASE_MS != null ? +process.env.RETRY_BASE_MS : 1000, timeoutMs = 15000, sleep = sleepMs } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(baseMs * 3 ** (i - 1));
    let r;
    try {
      r = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      last = Object.assign(new Error(`${e.name === 'TimeoutError' ? 'timeout' : 'network'} ${url.slice(0, 90)}`), { status: 0 });
      continue;
    }
    if (r.ok) return r.json();
    last = Object.assign(new Error(`${r.status} ${url.slice(0, 90)}`), { status: r.status });
    if (!retryable(r.status)) break;
  }
  if (tries > 1 && (last.status === 0 || retryable(last.status))) last.message += ` (after ${tries} tries)`;
  throw last;
}

module.exports = { getJSON, retryable };
