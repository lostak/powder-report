// Discord message text: *bold* → **bold**, and splitting a long post into several messages. Discord refuses a message
// over 2000 characters, and with every pass on (17 mountains) the full report runs past that. Rather than cut the
// bottom off (best day, weekend pick, warnings), the post goes out as consecutive messages, split at clean places:
// whole parts (a header, a mountain's row, the summary) where they fit, else whole lines; a single line too long for
// one message breaks at a " · " or a space, so a link (no spaces) is never cut.
'use strict';
const MAX = 1990;   // a little under Discord's 2000, as before

const bold = text => String(text).replace(/\*([^*\n]+)\*/g, '**$1**');

/** One line too long for a message → pieces of at most `max`, broken at the last " · " (or else space) that fits. */
function splitLine(line, max) {
  const out = [];
  while (line.length > max) {
    let at = line.lastIndexOf(' · ', max), skip = 3;
    if (at < max / 2) { const sp = line.lastIndexOf(' ', max); if (sp > at) { at = sp; skip = 1; } }
    if (at <= 0) { at = max; skip = 0; }   // one unbroken run longer than a whole message: nothing better to do
    out.push(line.slice(0, at));
    line = line.slice(at + skip);
  }
  out.push(line);
  return out;
}

/**
 * parts: a string, or an array of strings in reading order (each may hold several lines). → messages, each at most
 * `max` characters, joined back with newlines in the same order. A part that fits in one message is never split:
 * when it doesn't fit after what's already queued it starts the next message (so the summary lines stay together).
 * A part too big for any message flows line by line.
 */
function split(parts, max = MAX) {
  const msgs = [];
  let cur = '';
  const add = piece => {
    if (!cur) cur = piece;
    else if (cur.length + 1 + piece.length <= max) cur += '\n' + piece;
    else { msgs.push(cur); cur = piece; }
  };
  for (const part of [].concat(parts)) {
    if (part == null || part === '') continue;
    if (part.length <= max) add(part);
    else for (const line of part.split('\n')) for (const piece of splitLine(line, max)) add(piece);
  }
  if (cur) msgs.push(cur);
  return msgs.filter(m => m.trim());
}

/** What actually goes to Discord: bold converted, then split. */
const messages = (parts, max = MAX) => split([].concat(parts).filter(p => p != null).map(bold), max);

module.exports = { MAX, bold, split, splitLine, messages };
