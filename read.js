// Reads what follows the # of a link. `src/share.rs` writes it, so change both.
'use strict';

const FORM = 1, LONGEST = 4 << 20, UNPACKED = 8 << 20;

async function inflate(bytes) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > UNPACKED) { reader.cancel(); throw new Error('too large'); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const must = (ok, why) => { if (!ok) throw new Error(why); };

async function read(code) {
  code = code.trim().replace(/[=.,)>]+$/, '');
  must(code && code.length <= LONGEST && /^[\w-]+$/.test(code), 'not a link');
  const packed = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  if (packed[0] > FORM) throw Object.assign(new Error('newer'), { newer: true });
  const raw = await inflate(packed.subarray(1));
  let i = 0;
  // Numbers near zero in few bytes, seven bits at a time. They can be longer than 32 bits.
  const take = () => {
    let n = 0, by = 1;
    for (;;) {
      must(i < raw.length && by < 2 ** 57, 'too short');
      const b = raw[i++];
      n += (b & 127) * by;
      if (b < 128) break;
      by *= 128;
    }
    return n % 2 ? -(n + 1) / 2 : n / 2;
  };
  const long = take();
  must(long > 0 && i + long <= raw.length, 'too short');
  const about = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw.subarray(i, i + long)));
  i += long;
  const { a: start, c: n, m: tf, p: places } = about;
  must(Number.isInteger(n) && n > 0 && n <= 5000 && Number.isInteger(tf) && tf > 0 && Number.isInteger(start), 'odd');
  must(Number.isInteger(places) && places >= 0 && places <= 12, 'odd');
  const column = () => Array.from({ length: n }, take);
  const [gap, o, h, l, c] = [column(), column(), column(), column(), column()];
  const whole = 10 ** places;
  const candles = [];
  let t = start - tf, close = 0;
  for (let k = 0; k < n; k++) {
    t += tf + gap[k];
    const open = close + o[k];
    close = open + c[k];
    const high = Math.max(open, close) + h[k], low = Math.min(open, close) - l[k];
    must(h[k] >= 0 && l[k] >= 0 && low > 0 && (!k || t > candles[k - 1].t), 'odd');
    candles.push({ t, o: open / whole, h: high / whole, l: low / whole, c: close / whole });
  }
  const num = x => typeof x === 'number' && Number.isFinite(x);
  const price = p => (num(p) ? p / whole : null);
  const words = s => (typeof s === 'string' ? s.slice(0, 4000) : '');
  let deal = null;
  if (Array.isArray(about.t)) {
    const [side, open, end, entry, stop, target, exit, r] = about.t;
    must([side, end, entry, exit].every(num), 'odd');
    deal = { side: side < 0 ? -1 : 1, open: num(open) ? open : null, close: end, entry: price(entry), stop: price(stop), target: price(target), exit: price(exit), r: num(r) ? r : null };
  }
  const drawings = [];
  for (const d of (Array.isArray(about.d) ? about.d : []).slice(0, 500)) {
    if (!Array.isArray(d) || !Array.isArray(d[3]) || !d[3].every(num) || (d[4] && !(Array.isArray(d[4]) && d[4].every(num)))) continue;
    const kind = words(d[0]), fixed = kind.startsWith('anchored text') || kind.startsWith('anchored note');
    const at = [];
    for (let k = 0; k + 1 < d[3].length; k += 2) at.push(fixed ? [d[3][k] / 1e6, d[3][k + 1] / 1e5] : [start + d[3][k], d[3][k + 1] / whole]);
    const path = [];
    let [x, y] = [0, 0];
    for (let k = 0; d[4] && k + 1 < d[4].length; k += 2) { x += d[4][k]; y += d[4][k + 1]; path.push([x / 10, y / whole / 100]); }
    const [ink, width, dash, size, fill] = words(d[1]).split(' ');
    const pick = (s, all, or) => all[/^[0-3]$/.test(s) ? +s : or];
    drawings.push({
      kind, at, path, text: words(d[2]),
      ink: /^[0-9a-f]{6}$/i.test(ink) ? '#' + ink : null,
      width: pick(width, [1, 1.5, 2.5, 4], 1), dash: dash === 'Dashed' || dash === 'Dotted' ? dash : 'Solid',
      size: pick(size, [10, 12, 16, 22], 1), fill: pick(fill, [0, 1, 2, 3.5], 1),
    });
  }
  return { symbol: words(about.s), title: words(about.n), source: words(about.f), tf, places, candles, deal, drawings, note: words(about.x) };
}

if (typeof module !== 'undefined') module.exports = { read };
