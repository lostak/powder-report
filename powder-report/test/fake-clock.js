// Preloaded (via fake-fetch.js) into report.js runs: FAKE_NOW (any Date.parse-able time, e.g. 2026-12-09T12:00:00-07:00)
// moves the clock there, so "today", the weekend, quiet hours and the daily report don't depend on when the tests run.
// Date.now() and new Date() start at FAKE_NOW and tick on in real time from there; new Date(x) is unchanged.
'use strict';
if (process.env.FAKE_NOW) {
  const RealDate = Date, offset = RealDate.parse(process.env.FAKE_NOW) - RealDate.now();
  if (Number.isNaN(offset)) throw new Error(`FAKE_NOW is not a time: ${process.env.FAKE_NOW}`);
  global.Date = class Date extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + offset); }
    static now() { return RealDate.now() + offset; }
  };
}
