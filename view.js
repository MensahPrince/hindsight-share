// Draws a shared chart. Looks and rules follow `src/chart.rs`, `src/draw.rs`, `src/shapes.rs` and `src/notes.rs`.
'use strict';

const $ = id => document.getElementById(id);
const canvas = $('chart'), pen = canvas.getContext('2d');
const AXIS = 74, FOOT = 26, TAU = Math.PI * 2;
let shared = null, ink = {}, view = { right: 0, bar: 7 }, pointer = null, wanted = false;
// Set while drawing a frame.
let W = 0, H = 0, right = 0, bottom = 0, lo = 0, hi = 1;

const write = p => p.toLocaleString('en-US', { minimumFractionDigits: shared.places, maximumFractionDigits: shared.places });
const TIMEFRAMES = { 60: '1m', 300: '5m', 900: '15m', 3600: '1h', 14400: '4h', 86400: '1d' };
const two = n => String(n).padStart(2, '0');
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const when = t => { const d = new Date(t * 1000); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`; };
function lasted(s) {
  s = Math.abs(s);
  const [d, h, m] = [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60];
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

// Weekends take no room, so a time is a place among the candles.
function indexOf(t) {
  const all = shared.candles, last = all.length - 1;
  if (t <= all[0].t) return (t - all[0].t) / shared.tf;
  if (t >= all[last].t) return last + (t - all[last].t) / shared.tf;
  let [a, b] = [0, last];
  while (b - a > 1) { const m = (a + b) >> 1; if (all[m].t <= t) a = m; else b = m; }
  return a + (t - all[a].t) / (all[b].t - all[a].t);
}
const X = i => right - (view.right - i) * view.bar;
const Y = p => bottom - (p - lo) / (hi - lo) * bottom;
const spot = ([t, p]) => ({ x: X(indexOf(t)), y: Y(p) });

const faint = (color, share) => { const n = parseInt(color.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.min(1, share)})`; };
const over = color => { const n = parseInt(color.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 110 ? '#0e0e0e' : '#ffffff'; };

function stroke(points, color, width = 1, dash = 'Solid') {
  pen.beginPath();
  points.forEach((p, i) => (i ? pen.lineTo(p.x, p.y) : pen.moveTo(p.x, p.y)));
  pen.strokeStyle = color;
  pen.lineWidth = width;
  pen.lineCap = dash === 'Dotted' ? 'round' : 'butt';
  pen.lineJoin = 'round';
  pen.setLineDash(dash === 'Dotted' ? [0.1, 2.5 + 2 * width] : dash === 'Dashed' ? [4 + 2.5 * width, 3 + 2 * width] : []);
  pen.stroke();
  pen.setLineDash([]);
}
function area(points, color) {
  pen.beginPath();
  points.forEach((p, i) => (i ? pen.lineTo(p.x, p.y) : pen.moveTo(p.x, p.y)));
  pen.closePath();
  pen.fillStyle = color;
  pen.fill();
}
const box = (a, b) => [{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { x: a.x, y: b.y }];
const font = size => `${size}px system-ui, sans-serif`;
// Text beside a spot: `ax` and `ay` are the part of it that sits there, from 0 to 1.
function say(x, y, ax, ay, text, color, size = 12) {
  if (!text) return;
  pen.font = font(size);
  const rows = text.split('\n'), tall = size * 1.3;
  const w = Math.max(...rows.map(r => pen.measureText(r).width)), h = rows.length * tall;
  const [left, top] = [x - w * ax, y - h * ay];
  // On a backing, or it can't be read over candles.
  pen.fillStyle = faint(ink.bg, 0.8);
  pen.fillRect(left - 3, top - 1, w + 6, h + 2);
  pen.fillStyle = color;
  pen.textAlign = 'left';
  pen.textBaseline = 'middle';
  rows.forEach((r, i) => pen.fillText(r, left, top + tall * (i + 0.5)));
}
// Break text into rows no wider than `most`.
function wrap(text, most, size) {
  pen.font = font(size);
  return text.split('\n').flatMap(line => {
    const rows = [''];
    for (const word of line.split(/(?<=\s)/)) {
      let rest = word;
      if (rows[rows.length - 1] && pen.measureText(rows[rows.length - 1] + rest).width > most) rows.push('');
      // One word can be wider than that.
      while (pen.measureText(rest).width > most && rest.length > 1) {
        let n = rest.length;
        while (n > 1 && pen.measureText(rest.slice(0, n)).width > most) n = Math.floor(n * 0.8);
        rows[rows.length - 1] += rest.slice(0, n);
        rows.push('');
        rest = rest.slice(n);
      }
      rows[rows.length - 1] += rest;
    }
    return rows;
  });
}

// A drawing's own parts, ready to use.
function tools(d) {
  const p = d.at.map(spot);
  const color = d.ink || { arrowup: ink.up, 'arrow up': ink.up, 'arrow down': ink.down, highlighter: ink.gold, sticker: ink.gold, choch: ink.gold, mss: ink.gold, hh: ink.up, hl: ink.up, lh: ink.down, ll: ink.down }[d.kind] || ink.draw;
  return {
    d, p, a: p[0], b: p[1], c: p[2], color,
    line: (points, c = color, w = d.width) => stroke(points, c, w, d.dash),
    wash: (points, c = color, light = 0.1) => d.fill && area(points, faint(c, light * d.fill)),
    say: (x, y, ax, ay, text, c = color) => say(x, y, ax, ay, text, c),
  };
}
const minus = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const plus = (a, b, k = 1) => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const size = v => Math.hypot(v.x, v.y);
const unit = v => { const s = size(v) || 1; return { x: v.x / s, y: v.y / s }; };
const turn = v => ({ x: v.y, y: -v.x });
// Where a line through a toward b leaves the chart.
function onward(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const far = dx > 0 ? (right - a.x) / dx : dx < 0 ? -a.x / dx : dy > 0 ? (bottom - a.y) / dy : dy < 0 ? -a.y / dy : 1;
  return plus(a, { x: dx, y: dy }, Math.max(1, far));
}
function ring(mid, rx, ry, from = 0, to = TAU) {
  return Array.from({ length: 97 }, (_, i) => from + (to - from) * i / 96).map(k => ({ x: mid.x + Math.cos(k) * rx, y: mid.y + Math.sin(k) * ry }));
}
function levels(t, from, x0, x1, all) {
  let last = null;
  for (const [ratio, price] of all) {
    const y = Y(price), color = ratio === 0.618 && !t.d.ink ? ink.gold : t.color;
    t.line([{ x: x0, y }, { x: x1, y }], color);
    if (last === null || Math.abs(last - y) >= 15) {
      const name = `${ratio}  ${write(price)}`;
      if (x1 + 100 < right) t.say(x1 + 6, y, 0, 0.5, name, color);
      else t.say(Math.min(x1, right) - 6, y - 2, 1, 1, name, color);
      last = y;
    }
  }
  t.say(x0 - 6, from.y, 1, 0.5, t.d.text);
}
// A box with words in it.
function sign(mid, rows, s, back, edge, color, round = 3) {
  pen.font = font(s);
  const tall = s * 1.3, w = Math.max(...rows.map(r => pen.measureText(r).width), 8) + 16, h = rows.length * tall + 10;
  const [x, y] = [mid.x - w / 2, mid.y - h / 2];
  pen.beginPath();
  pen.roundRect(x, y, w, h, round);
  pen.fillStyle = back;
  pen.fill();
  if (edge) { pen.strokeStyle = edge; pen.lineWidth = 1; pen.stroke(); }
  pen.fillStyle = color;
  pen.textAlign = 'left';
  pen.textBaseline = 'middle';
  rows.forEach((r, i) => pen.fillText(r, x + 8, y + 5 + tall * (i + 0.5)));
}
// How large a box for words will be.
function room(rows, s) {
  pen.font = font(s);
  return { w: Math.max(...rows.map(r => pen.measureText(r).width), 8) + 16, h: rows.length * s * 1.3 + 10 };
}
const moved = (a, b) => `${b > a ? '+' : ''}${write(b - a)}  (${b > a ? '+' : ''}${((b - a) / a * 100).toFixed(2)}%)`;
function took(a, b) {
  const n = Math.round(Math.abs(indexOf(b) - indexOf(a)));
  return `${n} ${n === 1 ? 'bar' : 'bars'}, ${lasted(b - a)}`;
}
function position(t) {
  const { d, a, b } = t, side = d.kind === 'sell' ? -1 : 1;
  const [entry, stop, target] = d.at.map(p => p[1]);
  for (const [p, c] of [[stop, ink.down], [target, ink.up]]) {
    t.wash(box(a, { x: b.x, y: Y(p) }), c, 0.16);
    t.line([{ x: a.x, y: Y(p) }, { x: b.x, y: Y(p) }], c);
  }
  t.line([a, { x: b.x, y: a.y }], ink.text);
  const reward = (target - entry) * side / ((entry - stop) * side);
  const far = p => `${write(Math.abs(p - entry))} (${(Math.abs(p - entry) / entry * 100).toFixed(2)}%)`;
  const label = (p, c, text) => t.say(a.x, Y(p) + (p > entry ? -4 : 4), 0, p > entry ? 1 : 0, text, c);
  label(stop, ink.down, `Stop ${write(stop)}  risk ${far(stop)}`);
  label(target, ink.up, `Target ${write(target)}  gain ${far(target)}  ${Number.isFinite(reward) ? reward.toFixed(2) : 0}R`);
  t.say(a.x - 8, a.y, 1, 0.5, `${side > 0 ? 'Long' : 'Short'} ${write(entry)}`, ink.text);
  t.say(b.x + 8, a.y, 0, 0.5, d.text, ink.text);
}
const turns = names => t => {
  t.line(t.p);
  t.p.forEach((p, i) => {
    const near = t.p[i - 1] || t.p[i + 1], up = p.y < near.y;
    t.say(p.x, p.y + (up ? -6 : 6), 0.5, up ? 1 : 0, names[i]);
  });
  const end = t.p[t.p.length - 1];
  t.say(end.x + 14, end.y, 0, 0.5, t.d.text);
};
const swing = (name, high) => t => t.say(t.a.x, t.a.y + (high ? -5 : 5), 0.5, high ? 1 : 0, [name, t.d.text].filter(Boolean).join('  '));
const breaks = name => t => { t.line([t.a, t.b]); t.say((t.a.x + t.b.x) / 2, (t.a.y + t.b.y) / 2 - 3, 0.5, 1, [name, t.d.text].filter(Boolean).join('  ')); };
const mark = down => t => {
  const k = t.d.size / 12, y = down ? -k : k, at = (dx, dy) => ({ x: t.a.x + dx * k, y: t.a.y + dy * y });
  area([t.a, at(8, 9), at(3.5, 9), at(3.5, 20), at(-3.5, 20), at(-3.5, 9), at(-8, 9)], t.color);
  t.say(t.a.x, t.a.y + 24 * y, 0.5, down ? 1 : 0, t.d.text);
};
const hand = wide => t => {
  const start = indexOf(t.d.at[0][0]);
  const trail = t.d.path.map(([dt, dp]) => ({ x: X(start + dt / shared.tf), y: Y(t.d.at[0][1] + dp) }));
  if (trail.length < 2) return;
  if (wide) stroke(trail, faint(t.color, 0.35), 6 + t.d.width * 6); else t.line(trail);
  const end = trail[trail.length - 1];
  t.say(end.x + 8, end.y, 0, 0.5, t.d.text);
};
const closed = make => t => {
  const points = make(t), n = points.length, mid = points.reduce((s, p) => plus(s, p, 1 / n), { x: 0, y: 0 });
  t.wash(points);
  t.line([...points, points[0]]);
  t.say(mid.x, mid.y, 0.5, 0.5, t.d.text);
};
function bend(t, at) {
  t.line(Array.from({ length: 97 }, (_, i) => at(i / 96)));
  t.say(t.b.x + 8, t.b.y, 0, 0.5, t.d.text);
}
const words = t => wrap(t.d.text || 'Note', 320, t.d.size);
const side = t => { const r = room(words(t), t.d.size); return { ...r, mid: { x: t.a.x + r.w / 2, y: t.a.y } }; };
const pinned = t => { t.a = { x: t.d.at[0][0] * right, y: t.d.at[0][1] * bottom }; return side(t).mid; };

// What this page can draw. Hindsight has more.
const DRAW = {
  level: t => { t.line([{ x: 0, y: t.a.y }, { x: right, y: t.a.y }]); t.say(10, t.a.y - 3, 0, 1, t.d.text); },
  'level ray': t => { t.line([t.a, { x: Math.max(right, t.a.x), y: t.a.y }]); t.say(Math.max(0, t.a.x) + 10, t.a.y - 3, 0, 1, t.d.text); },
  trend: t => { t.line([t.a, t.b]); t.say(t.b.x + 6, t.b.y, 0, 0.5, t.d.text); },
  ray: t => { t.line([t.a, onward(t.a, t.b)]); t.say(t.b.x + 6, t.b.y, 0, 0.5, t.d.text); },
  extended: t => { t.line([onward(t.b, t.a), onward(t.a, t.b)]); t.say(t.b.x + 6, t.b.y, 0, 0.5, t.d.text); },
  info: t => {
    const [m, n] = t.d.at;
    t.line([t.a, t.b]);
    t.say(t.b.x + 8, t.b.y, 0, 0.5, [t.d.text, moved(m[1], n[1]), took(m[0], n[0])].filter(Boolean).join('\n'));
  },
  vertical: t => { t.line([{ x: t.a.x, y: 0 }, { x: t.a.x, y: bottom }]); t.say(t.a.x + 6, 20, 0, 0, t.d.text); },
  cross: t => { t.line([{ x: t.a.x, y: 0 }, { x: t.a.x, y: bottom }]); t.line([{ x: 0, y: t.a.y }, { x: right, y: t.a.y }]); t.say(t.a.x + 6, t.a.y - 4, 0, 1, t.d.text); },
  channel: t => {
    const { a, b, c } = t, k = (b.y - a.y) / (b.x - a.x), by = { x: 0, y: c.y - (a.y + (c.x - a.x) * k) };
    if (!Number.isFinite(by.y)) by.y = 0;
    t.wash([a, b, plus(b, by), plus(a, by)]);
    t.line([a, b]);
    t.line([plus(a, by), plus(b, by)]);
    stroke([plus(a, by, 0.5), plus(b, by, 0.5)], faint(t.color, 0.7), 1, 'Dashed');
    t.say(b.x + 6, b.y + by.y / 2, 0, 0.5, t.d.text);
  },
  arrow: t => {
    const { a, b } = t, way = unit(minus(b, a)), head = Math.min(size(minus(b, a)) / 2, 9 + 2 * t.d.width), out = turn(way);
    t.line([a, plus(b, way, -head * 0.8)]);
    area([b, plus(plus(b, way, -head), out, head * 0.45), plus(plus(b, way, -head), out, -head * 0.45)], t.color);
    t.say(a.x, a.y + (way.y < 0 ? 6 : -6), 0.5, way.y < 0 ? 0 : 1, t.d.text);
  },
  'arrow marker': t => {
    const { a, b } = t, way = unit(minus(b, a)), head = Math.min(size(minus(b, a)) * 0.45, 26), out = turn(way), neck = plus(b, way, -head), w = head * 0.6;
    area([a, plus(neck, out, w * 0.45), plus(neck, out, w), b, plus(neck, out, -w), plus(neck, out, -w * 0.45)], t.color);
    t.say(a.x, a.y + (way.y < 0 ? 8 : -8), 0.5, way.y < 0 ? 0 : 1, t.d.text);
  },
  'arrow up': mark(false),
  'arrow down': mark(true),
  flag: t => {
    const k = t.d.size / 12, top = { x: t.a.x, y: t.a.y - 26 * k };
    t.line([t.a, top]);
    area([top, { x: top.x + 17 * k, y: top.y + 6 * k }, { x: top.x, y: top.y + 12 * k }], t.color);
    t.say(top.x + 21 * k, top.y + 6 * k, 0, 0.5, t.d.text);
  },
  zone: t => { const all = box(t.a, t.b); t.wash(all, t.color, 0.14); t.line([...all, all[0]]); t.say(Math.min(t.a.x, t.b.x) + 6, Math.min(t.a.y, t.b.y) + 4, 0, 0, t.d.text); },
  ellipse: closed(t => ring({ x: (t.a.x + t.b.x) / 2, y: (t.a.y + t.b.y) / 2 }, Math.abs(t.b.x - t.a.x) / 2, Math.abs(t.b.y - t.a.y) / 2)),
  circle: closed(t => ring(t.a, size(minus(t.b, t.a)), size(minus(t.b, t.a)))),
  tri: closed(t => t.p),
  'rotated rectangle': closed(({ a, b, c }) => { const out = turn(unit(minus(b, a))), v = minus(c, a), k = v.x * out.x + v.y * out.y; return [a, b, plus(b, out, k), plus(a, out, k)]; }),
  polyline: t => {
    const [m, n] = [t.d.at[0], t.d.at[t.d.at.length - 1]], end = t.p[t.p.length - 1];
    if (t.p.length > 3 && m[0] === n[0] && m[1] === n[1]) t.wash(t.p);
    t.line(t.p);
    t.say(end.x + 8, end.y, 0, 0.5, t.d.text);
  },
  path: t => {
    const n = t.p.length, end = t.p[n - 1], way = unit(minus(end, t.p[n - 2])), out = turn(way), back = plus(end, way, -10);
    t.line(t.p);
    t.line([plus(back, out, 6), end, plus(back, out, -6)]);
    t.say(end.x + 8, end.y, 0, 0.5, t.d.text);
  },
  arc: t => {
    const { a, b, c } = t, u = minus(b, a), v = minus(c, a), k = 2 * (u.x * v.y - u.y * v.x), uu = size(u) ** 2, vv = size(v) ** 2;
    const mid = { x: a.x + (v.y * uu - u.y * vv) / k, y: a.y + (u.x * vv - v.x * uu) / k }, r = size(minus(a, mid));
    if (!(Math.abs(k) > 1 && r < 1e5)) { t.line([a, c, b]); return; }
    const [from, to, by] = [a, b, c].map(p => Math.atan2(p.y - mid.y, p.x - mid.x)), round = x => ((x - from) % TAU + TAU) % TAU;
    const rim = ring(mid, r, r, from, from + (round(by) < round(to) ? round(to) : round(to) - TAU));
    t.wash(rim);
    t.line(rim);
    t.say(b.x + 8, b.y, 0, 0.5, t.d.text);
  },
  curve: t => {
    const { a, b, c } = t, k = { x: 2 * c.x - (a.x + b.x) / 2, y: 2 * c.y - (a.y + b.y) / 2 };
    bend(t, s => { const u = 1 - s, f = i => a[i] * u * u + k[i] * 2 * u * s + b[i] * s * s; return { x: f('x'), y: f('y') }; });
  },
  'double curve': t => {
    const [a, b, c, d] = t.p, one = i => (-5 * a[i] + 18 * c[i] - 9 * d[i] + 2 * b[i]) / 6, two = i => (2 * a[i] - 9 * c[i] + 18 * d[i] - 5 * b[i]) / 6;
    bend(t, s => { const u = 1 - s, f = i => a[i] * u ** 3 + one(i) * 3 * u * u * s + two(i) * 3 * u * s * s + b[i] * s ** 3; return { x: f('x'), y: f('y') }; });
  },
  brush: hand(false),
  highlighter: hand(true),
  retrace: t => {
    const [m, n] = t.d.at, { a, b } = t, leg = Math.abs(b.x - a.x);
    stroke([a, b], faint(t.color, 0.6), 1, 'Dashed');
    levels(t, a, Math.min(a.x, b.x), Math.max(a.x, b.x) + Math.max(leg, 140), [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].map(r => [r, n[1] + r * (m[1] - n[1])]));
  },
  extend: t => {
    const [m, n, o] = t.d.at, { a, b, c } = t;
    stroke([a, b, c], faint(t.color, 0.6), 1, 'Dashed');
    levels(t, c, c.x, c.x + Math.max(Math.abs(b.x - a.x), 140), [0, 0.618, 1, 1.272, 1.618, 2.618].map(r => [r, o[1] + r * (n[1] - m[1])]));
  },
  buy: position,
  sell: position,
  measure: t => {
    const [m, n] = t.d.at, c = t.d.ink || (n[1] >= m[1] ? ink.up : ink.down), all = box(t.a, t.b), up = t.b.y <= t.a.y;
    t.wash(all, c, 0.14);
    t.line([...all, all[0]], c);
    const rows = [moved(m[1], n[1]), took(m[0], n[0]), t.d.text].filter(Boolean);
    t.say((t.a.x + t.b.x) / 2, t.b.y + (up ? -5 : 5), 0.5, up ? 1 : 0, rows.join('\n'), c);
  },
  'date range': t => {
    const { a, b } = t, y = (a.y + b.y) / 2, way = Math.sign(b.x - a.x);
    t.wash(box(a, b));
    for (const x of [a.x, b.x]) t.line([{ x, y: a.y }, { x, y: b.y }]);
    t.line([{ x: a.x, y }, { x: b.x, y }]);
    t.line([{ x: b.x - 7 * way, y: y - 4 }, { x: b.x, y }, { x: b.x - 7 * way, y: y + 4 }]);
    t.say((a.x + b.x) / 2, Math.max(a.y, b.y) + 6, 0.5, 0, [took(t.d.at[0][0], t.d.at[1][0]), t.d.text].filter(Boolean).join('\n'));
  },
  'price range': t => {
    const { a, b } = t, x = (a.x + b.x) / 2, way = Math.sign(b.y - a.y);
    t.wash(box(a, b));
    for (const y of [a.y, b.y]) t.line([{ x: a.x, y }, { x: b.x, y }]);
    t.line([{ x, y: a.y }, { x, y: b.y }]);
    t.line([{ x: x - 4, y: b.y - 7 * way }, { x, y: b.y }, { x: x + 4, y: b.y - 7 * way }]);
    t.say(x, b.y + 6 * way, 0.5, way < 0 ? 1 : 0, [moved(t.d.at[0][1], t.d.at[1][1]), t.d.text].filter(Boolean).join('\n'));
  },
  hh: swing('HH', true), lh: swing('LH', true), hl: swing('HL', false), ll: swing('LL', false),
  bos: breaks('BOS'), choch: breaks('CHoCH'), mss: breaks('MSS'),
  abcd: turns('ABCD'),
  impulse: turns(['0', '1', '2', '3', '4', '5']),
  correction: turns(['0', 'A', 'B', 'C']),
  'wave triangle': turns(['0', 'A', 'B', 'C', 'D', 'E']),
  'double combo': turns(['0', 'W', 'X', 'Y']),
  'triple combo': turns(['0', 'W', 'X', 'Y', 'X', 'Z']),
  sticker: t => { pen.font = font(t.d.size * 1.6); pen.fillStyle = t.color; pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.fillText(t.d.text, t.a.x, t.a.y); },
  text: t => sign(side(t).mid, words(t), t.d.size, 'transparent', null, t.color),
  'anchored text': t => sign(pinned(t), words(t), t.d.size, 'transparent', null, t.color),
  'anchored note': t => sign(pinned(t), words(t), t.d.size, ink.panel, t.color, t.d.ink || ink.text),
  note: t => {
    const rows = words(t), r = room(rows, t.d.size);
    stroke([t.a, { x: t.a.x, y: t.a.y - 14 }], t.color);
    area(ring(t.a, 3, 3), t.color);
    sign({ x: t.a.x, y: t.a.y - 14 - r.h / 2 }, rows, t.d.size, ink.panel, t.color, t.d.ink || ink.text);
  },
  price: t => { t.d = { ...t.d, text: [write(t.d.at[0][1]), t.d.text].filter(Boolean).join('  ') }; DRAW.note(t); },
  callout: t => {
    const rows = words(t), r = room(rows, t.d.size), out = turn(unit(minus(t.a, t.b)));
    area([plus(t.b, out, r.h * 0.3), plus(t.b, out, -r.h * 0.3), t.a], t.color);
    sign(t.b, rows, t.d.size, ink.panel, t.color, t.d.ink || ink.text, 6);
  },
  'price note': t => {
    stroke([t.a, t.b], t.color);
    area(ring(t.a, 3, 3), t.color);
    sign(t.b, wrap([write(t.d.at[0][1]), t.d.text].filter(Boolean).join('  '), 320, t.d.size), t.d.size, ink.panel, t.color, t.d.ink || ink.text);
  },
  comment: t => {
    const rows = words(t), r = room(rows, t.d.size), [left, foot] = [t.a.x - 14, t.a.y - 10];
    area([t.a, { x: left + 8, y: foot - 2 }, { x: left + 24, y: foot - 2 }], t.color);
    sign({ x: left + r.w / 2, y: foot - r.h / 2 }, rows, t.d.size, t.color, null, over(t.color), 9);
  },
  signpost: t => {
    const c = shared.candles[Math.round(indexOf(t.d.at[0][0]))];
    if (c) {
      const [h, l] = [Y(c.h), Y(c.l)], y = t.a.y <= h ? h - 3 : t.a.y >= l ? l + 3 : t.a.y;
      stroke([t.a, { x: t.a.x, y }], t.color, 1.5);
      area(ring({ x: t.a.x, y }, 2.5, 2.5), t.color);
    }
    sign(t.a, words(t), t.d.size, t.color, null, over(t.color), 4);
  },
  table: t => {
    const rows = t.d.text.split('\n').map(r => r.split('\t')), s = t.d.size, tall = s * 1.3 + 10, n = Math.max(...rows.map(r => r.length));
    pen.font = font(s);
    const wide = Array.from({ length: n }, (_, k) => Math.max(24, ...rows.map(r => pen.measureText(r[k] || '').width)) + 16);
    const all = box(t.a, { x: t.a.x + wide.reduce((a, b) => a + b, 0), y: t.a.y + tall * rows.length }), thin = faint(t.color, 0.45);
    area(all, ink.panel);
    stroke([...all, all[0]], t.color);
    for (let i = 1; i < rows.length; i++) stroke([{ x: all[0].x, y: t.a.y + tall * i }, { x: all[1].x, y: t.a.y + tall * i }], thin);
    let x = t.a.x;
    wide.forEach((w, k) => {
      if (k) stroke([{ x, y: all[0].y }, { x, y: all[2].y }], thin);
      pen.fillStyle = t.d.ink || ink.text;
      pen.textAlign = 'left';
      pen.textBaseline = 'middle';
      rows.forEach((r, i) => pen.fillText(r[k] || '', x + 8, t.a.y + tall * (i + 0.5)));
      x += w;
    });
  },
  post: t => {
    const [link, who, date = '', ...said] = t.d.text.split('\n'), s = t.d.size;
    const rows = who ? [who, ...wrap(said.join('\n'), 280, s), date].filter(Boolean) : [link], r = room(rows, s);
    sign({ x: t.a.x + r.w / 2, y: t.a.y + r.h / 2 }, rows, s, ink.panel, t.color, t.d.ink || ink.text, 6);
  },
};
const known = d => Object.hasOwn(DRAW, d.kind);

// A round step that leaves about `room` pixels between lines.
function step(span, pixels, gap) {
  const rough = span / pixels * gap, ten = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 5, 10].map(k => k * ten).find(s => s >= rough);
}

function tag(y, text, back) {
  pen.fillStyle = back;
  pen.fillRect(right, y - 9, AXIS, 18);
  pen.fillStyle = over(back);
  pen.font = font(11);
  pen.textAlign = 'left';
  pen.textBaseline = 'middle';
  pen.fillText(text, right + 6, y);
}

function trade(d) {
  const x0 = X(indexOf(Math.floor((d.open ?? d.close) / shared.tf) * shared.tf)), x1 = X(indexOf(Math.floor(d.close / shared.tf) * shared.tf));
  const to = Math.max(x1, x0 + 40), entry = { x: x0, y: Y(d.entry) }, exit = { x: x1, y: Y(d.exit) };
  for (const [p, c, name] of [[d.stop, ink.down, 'stop'], [d.target, ink.up, 'target']]) {
    if (p === null) continue;
    area(box(entry, { x: to, y: Y(p) }), faint(c, 0.12));
    stroke([{ x: x0, y: Y(p) }, { x: to, y: Y(p) }], c, 1, 'Dashed');
    say(to + 6, Y(p), 0, 0.5, name, c, 11);
  }
  const won = (d.r ?? (d.exit - d.entry) * d.side) >= 0 ? ink.up : ink.down, color = d.side > 0 ? ink.up : ink.down;
  if (d.open === null) stroke([{ x: x0 - 30, y: entry.y }, entry], color, 1.5);
  else {
    const y = 2 * d.side;
    area([{ x: x0, y: entry.y + y }, { x: x0 - 5.5, y: entry.y + 6 * y }, { x: x0 + 5.5, y: entry.y + 6 * y }], color);
    say(x0, entry.y + 8 * y, 0.5, d.side > 0 ? 0 : 1, d.side > 0 ? 'Buy' : 'Sell', ink.text, 11);
  }
  stroke([entry, exit], won, 1, 'Dashed');
  area(ring(exit, 5, 5), won);
  area(ring(exit, 3, 3), ink.bg);
}

function draw() {
  wanted = false;
  const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  [W, H] = [r.width, r.height];
  if (!shared || W < 50 || H < 50) return;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) [canvas.width, canvas.height] = [Math.round(W * dpr), Math.round(H * dpr)];
  pen.setTransform(dpr, 0, 0, dpr, 0, 0);
  [right, bottom] = [W - AXIS, H - FOOT];
  if (view.fit) {
    view.bar = Math.min(60, right / (shared.candles.length + 5));
    view.right = shared.candles.length + 3.5;
  }
  const all = shared.candles, from = Math.max(0, Math.floor(view.right - right / view.bar)), upto = Math.min(all.length, Math.ceil(view.right) + 1);
  const seen = all.slice(from, upto).length ? all.slice(from, upto) : all;
  lo = Math.min(...seen.map(c => c.l));
  hi = Math.max(...seen.map(c => c.h));
  // Room for the trade, when it's on screen.
  const d = shared.deal;
  if (d && indexOf(d.close) >= from && indexOf(d.open ?? d.close) <= upto) for (const p of [d.stop, d.target, d.entry, d.exit]) if (p !== null) [lo, hi] = [Math.min(lo, p), Math.max(hi, p)];
  const pad = (hi - lo || hi * 0.01) * 0.1;
  [lo, hi] = [lo - pad, hi + pad];

  pen.fillStyle = ink.bg;
  pen.fillRect(0, 0, W, H);
  pen.font = font(11);
  const by = step(hi - lo, bottom, 48);
  for (let p = Math.ceil(lo / by) * by; p < hi; p += by) {
    stroke([{ x: 0, y: Y(p) }, { x: right, y: Y(p) }], ink.grid);
    pen.fillStyle = ink.dim;
    pen.textAlign = 'left';
    pen.textBaseline = 'middle';
    pen.fillText(write(p), right + 6, Y(p));
  }
  const every = Math.max(1, Math.ceil(90 / view.bar));
  for (let i = Math.ceil(from / every) * every; i < all.length && X(i) < right - 20; i += every) {
    if (X(i) < 24) continue;
    stroke([{ x: X(i), y: 0 }, { x: X(i), y: bottom }], ink.grid);
    const t = new Date(all[i].t * 1000), before = i >= every ? new Date(all[i - every].t * 1000) : null;
    const day = !before || before.getUTCDate() !== t.getUTCDate() || before.getUTCMonth() !== t.getUTCMonth();
    pen.fillStyle = day ? ink.text : ink.dim;
    pen.textAlign = 'center';
    pen.fillText(day || shared.tf >= 86400 ? `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}` : `${two(t.getUTCHours())}:${two(t.getUTCMinutes())}`, X(i), bottom + FOOT / 2);
  }

  pen.save();
  pen.beginPath();
  pen.rect(0, 0, right, bottom);
  pen.clip();
  const wide = Math.max(1, Math.min(view.bar * 0.7, view.bar - 1));
  for (let i = from; i < upto; i++) {
    const c = all[i], x = X(i);
    pen.fillStyle = c.c >= c.o ? ink.up : ink.down;
    pen.fillRect(x - 0.5, Y(c.h), 1, Math.max(1, Y(c.l) - Y(c.h)));
    if (view.bar >= 2.5) pen.fillRect(x - wide / 2, Math.min(Y(c.o), Y(c.c)), wide, Math.max(1, Math.abs(Y(c.o) - Y(c.c))));
  }
  if (d) trade(d);
  for (const g of shared.drawings) if (known(g) && g.at.length) DRAW[g.kind](tools(g));
  pen.restore();

  const last = all[all.length - 1];
  if (last.c > lo && last.c < hi) tag(Y(last.c), write(last.c), last.c >= last.o ? ink.up : ink.down);
  if (pointer && pointer.x < right && pointer.y < bottom) {
    const i = Math.max(0, Math.min(all.length - 1, Math.round(view.right - (right - pointer.x) / view.bar))), c = all[i], p = hi - pointer.y / bottom * (hi - lo);
    stroke([{ x: X(i), y: 0 }, { x: X(i), y: bottom }], ink.dim, 1, 'Dashed');
    stroke([{ x: 0, y: pointer.y }, { x: right, y: pointer.y }], ink.dim, 1, 'Dashed');
    tag(pointer.y, write(p), ink.text);
    say(8, 6, 0, 0, `${when(c.t)}   O ${write(c.o)}  H ${write(c.h)}  L ${write(c.l)}  C ${write(c.c)}`, c.c >= c.o ? ink.up : ink.down, 12);
  }
}
const again = () => { if (!wanted) { wanted = true; requestAnimationFrame(draw); } };

// Keep a few candles in sight.
function settle() {
  const screen = right / view.bar;
  view.right = Math.max(3, Math.min(shared.candles.length - 4 + screen, view.right));
}
function zoom(by, x) {
  view.fit = false;
  const i = view.right - (right - x) / view.bar;
  view.bar = Math.max(Math.min(1, right / shared.candles.length), Math.min(80, view.bar * by));
  view.right = i + (right - x) / view.bar;
  settle();
  again();
}
function pan(pixels) { view.fit = false; view.right -= pixels / view.bar; settle(); again(); }

const fingers = new Map();
const place = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, place(e)); });
canvas.addEventListener('pointermove', e => {
  const now = place(e), was = fingers.get(e.pointerId);
  pointer = now;
  if (was) {
    const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
    fingers.set(e.pointerId, now);
    if (other) {
      zoom(Math.abs(now.x - other.x) > 10 && Math.abs(was.x - other.x) > 10 ? Math.abs(now.x - other.x) / Math.abs(was.x - other.x) : 1, (now.x + other.x) / 2);
      pan((now.x - was.x) / 2);
    } else pan(now.x - was.x);
  }
  again();
});
for (const name of ['pointerup', 'pointercancel']) canvas.addEventListener(name, e => { fingers.delete(e.pointerId); if (e.pointerType !== 'mouse') { pointer = null; again(); } });
canvas.addEventListener('pointerleave', () => { pointer = null; again(); });
canvas.addEventListener('wheel', e => { e.preventDefault(); if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) pan(-e.deltaX); else zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), place(e).x); }, { passive: false });
canvas.addEventListener('dblclick', () => { view.fit = true; again(); });
canvas.addEventListener('keydown', e => {
  const does = { ArrowLeft: () => pan(60), ArrowRight: () => pan(-60), '+': () => zoom(1.25, right / 2), '=': () => zoom(1.25, right / 2), '-': () => zoom(0.8, right / 2), 0: () => { view.fit = true; again(); } }[e.key];
  if (does) { e.preventDefault(); does(); }
});
new ResizeObserver(again).observe(canvas);

function dress(light) {
  document.documentElement.classList.toggle('light', light);
  $('theme').textContent = light ? 'Dark' : 'Light';
  ink = light
    ? { bg: '#ffffff', panel: '#f8f9fb', grid: '#f0f1f4', dim: '#62656f', text: '#1b1e27', up: '#089981', down: '#f23645', draw: '#2b74bd', gold: '#8f5f00' }
    : { bg: '#0e0e0e', panel: '#131313', grid: '#181818', dim: '#9a9a9a', text: '#dbdbdb', up: '#089981', down: '#f23645', draw: '#7fb2e5', gold: '#e3b34c' };
  again();
}

function facts(s) {
  const d = s.deal, line = $('facts');
  line.hidden = !d;
  line.replaceChildren();
  if (!d) return;
  const add = (name, text, tone = '') => {
    const span = document.createElement('span'), small = document.createElement('small'), b = document.createElement('b');
    [small.textContent, b.textContent, b.className] = [name, text, tone];
    span.append(small, b);
    line.append(span);
  };
  add('Side', d.side > 0 ? 'Buy' : 'Sell', d.side > 0 ? 'up' : 'down');
  add('Entry', write(d.entry));
  if (d.stop !== null) add('Stop', write(d.stop));
  if (d.target !== null) add('Target', write(d.target));
  add('Exit', write(d.exit));
  if (d.r !== null) add('Result', `${d.r < 0 ? '' : '+'}${d.r.toFixed(2)}R`, d.r < 0 ? 'down' : 'up');
  add(d.open === null ? 'Closed' : 'Opened', `${when(d.open ?? d.close)} UTC`);
}

function message(title, text) {
  const h = document.createElement('h2'), p = document.createElement('p');
  [h.textContent, p.textContent] = [title, text];
  $('message').replaceChildren(h, p);
  $('message').hidden = false;
  for (const id of ['chart', 'facts', 'missing', 'note', 'open', 'about']) $(id).hidden = true;
  $('title').textContent = 'Hindsight';
}

async function load() {
  const code = location.hash.slice(1);
  shared = null;
  if (!code) return message('Nothing to show yet', 'This page shows trades and charts shared from Hindsight, a desktop app for replaying markets and learning from your own trades. Open a link that someone sent you to see one.');
  let s;
  try {
    s = await read(code);
  } catch (e) {
    return e.newer
      ? message('This link is newer than this page', 'Reload the page to get its latest version.')
      : message("This link can't be read", 'Part of it may be missing. Some apps cut long links short, so ask for it again, or copy all of it.');
  }
  shared = s;
  $('message').hidden = true;
  $('chart').hidden = $('about').hidden = false;
  const tf = TIMEFRAMES[s.tf] || lasted(s.tf);
  $('title').textContent = [s.title || s.symbol, tf, s.source].filter(Boolean).join('  ·  ');
  document.title = `${s.symbol} ${tf} – Hindsight`;
  facts(s);
  $('note').hidden = !s.note;
  $('note').textContent = s.note;
  const n = s.drawings.filter(g => !known(g)).length;
  $('missing').hidden = !n;
  $('missing').textContent = n === 1 ? 'Open in Hindsight to see 1 more drawing.' : `Open in Hindsight to see ${n} more drawings.`;
  const open = $('open');
  open.hidden = false;
  open.href = `hindsight://open/${code}`;
  open.onclick = () => setTimeout(() => { if (document.hasFocus()) $('about').textContent = 'If nothing opened, Hindsight isn’t installed here. It isn’t released yet, but you can see the whole trade on this page.'; }, 1500);
  view = { right: 0, bar: 7, fit: true };
  again();
}

const chosen = (() => { try { return localStorage.getItem('light'); } catch { return null; } })();
dress(chosen === null ? matchMedia('(prefers-color-scheme: light)').matches : chosen === 'yes');
$('theme').addEventListener('click', () => {
  const light = !document.documentElement.classList.contains('light');
  try { localStorage.setItem('light', light ? 'yes' : 'no'); } catch { /* It just won't be remembered. */ }
  dress(light);
});
addEventListener('hashchange', load);
load();
