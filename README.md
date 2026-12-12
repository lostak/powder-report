# Powder report

Every 5 minutes a GitHub Actions job checks the snow at Bradley's ski mountains and posts urgent alerts to the Discord powder channel. No browser, no keys, public data only:

- **Forecast** – the National Weather Service grid forecast (`snowfallAmount`) for each mountain, bucketed into ski days (snow from 6 PM the evening before through 6 PM counts for that day).
  - 🚨 **POWDER ALERT** when any mountain is forecast 8"+ over the coming weekend, or 12"+ on a weekday. One alert per storm day; a 🚨 **POWDER UPDATE** follows only if the forecast grows by 4"+ more.
- **Overnight** – the nearest SNOTEL snow stake (USDA, within 15 miles) for each mountain; new snow = rise in snow depth over the last 24 hours.
  - 🚨 **POWDER DAY** when any stake shows 6"+ new snow, once per day, with a link to the resort's own snow report.
- 🌙 **Powder tomorrow** (evening heads-up): from 7 PM, when any mountain's NWS forecast for tomorrow's ski day (6 PM tonight
  through 6 PM tomorrow) is 6"+, one post per ski day names the best mountain (wind holds count against it, as in "This
  weekend"), the others with 1"+, its lift-hours temperature, gusts and snow quality, and any NWS warnings, so there's
  time to set the alarm and pack the car before the 4:30 AM POWDER DAY post confirms it, e.g.
  `🌙 Powder tomorrow – Thu, Dec 10 – Steamboat 9"` / `NWS forecast, 6 PM tonight to 6 PM tomorrow: Steamboat 9" · Winter Park 7" · Copper 4"`.
  It stops when forecast quiet hours start (10 PM), and is skipped when a 🚨 POWDER ALERT for that day went out in the
  last 3 hours. Change it under `eveningHeadsUp` in `mountains.json` (`from`: hour it starts, `inches`; `null` turns it off).

**Quiet hours** (Mountain time): forecast alerts that come up between 10 PM and 6 AM wait and post on the first run after
6 AM (if the storm is still forecast then); a powder day found between 10 PM and 4:30 AM posts on the first run after 4:30 AM.
Held, not dropped. Change the hours under `quietHours` in `mountains.json` (`powderDayTo: 4.5` = 4:30 AM).

**Delivery:** an alert is only marked as sent once Discord accepts it. Discord rate limits (429, honoring its
Retry-After), 5xx and timeouts are retried twice; if a post still fails, the run carries on (other alerts, the state
file) and the next run 5 minutes later tries that alert again, so a Discord outage doesn't lose an alert (and a delivered one isn't repeated). The same
goes for the daily report. The webhook URL is never written to the log.

**Long posts:** Discord caps a message at 2000 characters, and with every pass on (17 mountains) the report runs past
that. Instead of losing the bottom lines, a long report or powder-day post goes out as two or more messages in a row,
split between mountains' rows (never inside a line or a link), with the header and warnings first and the best day,
weekend pick and "since yesterday" kept together at the end. It counts as delivered (and "since yesterday" moves on)
only once every message is in; if one fails, nothing after it is posted and the next run sends the whole post again.

Edit [`powder-report/mountains.json`](powder-report/mountains.json) to change passes (`ikon`, `epic`, `local`), add `extra` mountains by name, or tune thresholds. State (what has been alerted) is committed to `powder-report/state/state.json`.

Needs the repo secret `DISCORD_WEBHOOK_URL` (a webhook for the Discord powder channel; Slack was retired Nov 9, 2026).
Part of [My Life](https://github.com/lostak/my-life).

`.github/workflows/notify.yml` is a relay Claude's scheduled tasks use to post to the Discord powder channel (same
retries as above; the run fails if Discord still refuses):
`gh workflow run notify.yml -R lostak/powder-report --ref main -f text="$(cat /tmp/msg.txt)"`.

A full snow report (every mountain, 7 days, overnight totals) posts every morning at 6 AM, or on demand:
`gh workflow run powder-report.yml -R lostak/powder-report --ref main -f report=true` (Pocket: "personal snow report").
The report lists the snowiest mountain first with its 7-day total, bolds any 3"+ day, adds overnight snow where the
stake rose and, where 1"+ more fell earlier in the last 72 hours, the stake's **3-day** rise, so a storm that ended a day or
two ago still points you at the fresh snow (e.g. `*Steamboat* 7.8" – Sat *4.1* · … | overnight +2" | 3 days +11" | base 11"`;
it comes from the same hourly SNOTEL request, which now asks for 96 hours, and settling makes it read a little low), folds mountains with under 1" all week into one "little or no snow" line, and names any source it couldn't read. Under the mountains it gives the
**best day to go** (the snowiest single day anywhere, with the other 3"+ mountains that day), the weekend pick, and
**since yesterday**: which mountains' forecasts grew or shrank 2"+ for the same days since the last report, so you can
tell a building storm from a fading one (e.g. `Since yesterday: Steamboat ↑10" · Winter Park ↓3"`). The best day and
the weekend pick also say what the day will feel like, from the same NWS grid during lift hours (9 AM–4 PM): temperature,
wind gusts (45 mph+ adds "lift holds likely") and snow quality from NWS's snow-to-liquid ratio ("light dry snow" at 15:1+,
"heavy wet snow" under 10:1), e.g. `Best day to go: Tue, Dec 15 – Steamboat 9" · 8–14°F, gusts 12 mph, light dry snow`;
a 🚨 POWDER ALERT carries the same `Conditions at …` line.

**Today:** the summary opens with where to ski *today*, since the best day and the weekend pick look ahead: the mountain
with the most fresh snow right now – last night's rise at its stake, plus the NWS snow still to fall from 6 AM to 4 PM,
plus half of anything else that rose in the last 3 days (skied and blown around since) – with its lift-hours
temperature, gusts and snow quality, and the next two with 2"+. As in "This weekend", a mountain with gusts of 45 mph+
counts for half, so when a snowier one isn't the pick it is listed right after with "(wind holds)" and the reason is on
the line, e.g. `Today: Steamboat – overnight +7", 2" more by 4 PM · 8–14°F, gusts 20 mph, light dry snow · also Winter Park +9" (wind holds), Copper +4"`.
With no new snow anywhere it names the calmest, warmest mountain (`Today: no new snow – calmest: Copper 18–25°F, calm`).
It uses only what the report already read, and an on-demand report from 3 PM on leaves it out (no day left to ski).

**Season so far:** above the best day, the report says how deep the snowpack is against normal at each mountain's
SNOTEL stake (snow water today as a % of its 1991–2020 median for the date; mountains sharing a stake share an entry),
e.g. `Snowpack vs normal: Steamboat 112% · Winter Park, Eldora 85% · Copper 64%`. Every **Monday** it adds a
**forecast check** for the week before: what NWS forecast the morning before each ski day (each report saves
tomorrow's forecast in `state.dayAhead`, two weeks kept) against how much the stake's depth rose those days, with a
verdict, e.g. `Forecast check, Dec 7–13: NWS was about right – Steamboat 14" forecast → 11" fell · Winter Park 6" → 9"`.
"Ran high" means the stakes saw under 60% of the forecast (new snow settles, so stakes read a little low); "more snow
fell" means 25%+ over. It needs 5+ days of saved forecasts, so it first shows a week after this went in. Both come
from one SNOTEL daily request (`duration=DAILY`, `centralTendencyType=MEDIAN`), made only when the report posts
(confirmed against the live AWDB API on Dec 12, 2026: each daily value carries its `median`); if it
fails the report still goes out and names "SNOTEL snowpack" as unread. The parse is defensive, since the live answer is
only known from AWDB's docs: it takes the documented array of station rows, one bare row or rows wrapped in `{ data }`,
reads numbers sent as strings, drops blank or `NaN` readings (never 0" or `NaN%`), merges a station split over rows, and
reads only a stake's first sensor when it has two. If SNOTEL answers but with no medians at all (the sign the field
changed), there is no made-up %: the report names "SNOTEL snowpack" as unread and the run log says `no medians in the answer`. Change the day with `forecastCheckDay` in
`mountains.json` (0 = Sunday … 6 = Saturday).

**This weekend:** the **Thursday and Friday** reports add a short section for Saturday and Sunday in place of the
one-line weekend pick: the best mountain each day with its snow (as the range NWS amounts usually land in 2–3 days out,
±20%), temperature, gusts and snow quality, plus the next two snowiest; any NWS warning that is on between Friday 6 PM
and Sunday 4 PM (with when it starts, if it hasn't yet); and a one-line verdict, e.g.

```
This weekend – Sat, Dec 19 & Sun, Dec 20
Sat: Steamboat 6–9" · 8–14°F, gusts 12 mph, light dry snow · also Winter Park 5", Copper 4"
Sun: Steamboat 2–3" · 5–12°F, gusts 30 mph · also Winter Park 1"
⚠️ Weekend warnings: Winter Storm Warning Fri 11 PM–Sun 5 AM (Steamboat, Winter Park)
Verdict: Saturday at Steamboat looks best: 6–9", light dry snow
```

Snow decides the best mountain, but one with gusts of 45 mph+ (lift holds likely) counts for half its inches; on a dry
day the calmest, warmest mountain is named instead. It uses only the forecast and warnings the report already read (no
extra requests) and is one part of the post, so a long report never splits it. Change the days with
`weekendOutlookDays` in `mountains.json` (0 = Sunday … 6 = Saturday; `[]` turns it off).

**NWS warnings:** the report (and a 🚨 POWDER DAY post) opens with any active National Weather Service alert that matters
for a ski day at your mountains – winter storm / blizzard / winter weather (the drive: check [cotrip.org](https://cotrip.org)),
high wind (lift holds), avalanche warnings and extreme cold – one line each, most serious first, e.g.
`⚠️ Winter Storm Warning until Sun 5 AM – Steamboat, Winter Park: snowy roads, check cotrip.org`. They come from
`api.weather.gov/alerts/active` (public, no key), read only when something is about to post. Weather APIs that hiccup (5xx, 429,
timeouts) are retried twice with a short backoff, and a cached NWS grid that starts answering 404 is looked up again,
so one bad answer doesn't drop a mountain from an alert.

Tests (no network; `test/fake-fetch.js` stands in for NWS (forecast grid and alerts) / SNOTEL / Discord, `test/gcal.test.js` scripts Google,
`test/discord.test.js` covers splitting long posts, `test/season.test.js` the snowpack and forecast check,
`test/weekend.test.js` the "This weekend" section, `test/tonight.test.js` the evening heads-up, `test/today.test.js` the "Today" line):
`cd powder-report && node --test test/*.test.js`.
The end-to-end tests run on a pinned clock (`test/fake-clock.js`), Wednesday Dec 9 2026 at noon Mountain time by default,
so they pass whatever day or hour CI runs. To try another moment, set `FAKE_NOW`, e.g.
`FAKE_NOW=2026-12-12T03:00:00-07:00 node --test test/*.test.js` (3 AM on a Saturday).

With `GCAL_SA_KEY` + `GCAL_CALENDAR_ID` set (a Google service account the calendar is shared with), the mountains come from
the `PASSES:` / `MOUNTAINS:` lines of the app's silent **"Personal: life settings"** event, and alerts also become
"Personal: powder alert – …" / "Personal: powder day – …" calendar events for the app and the morning brief. Calendar
calls retry 429 / 5xx too, and each new event carries its own id, so a retried insert can't create a duplicate event.
`powder-report/gcal.js` is the canonical copy of the calendar helper the other watcher repos carry (golf-watcher,
game-price-watcher, my-life/picks): to update one, copy `gcal.js` and `net.js` together.
