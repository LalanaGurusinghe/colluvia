// The charts in the sections below the map. Plain HTML, SVG and canvas, coloured by the theme tokens in style.css.
import { $, make, css, say, one, signed, count } from './util.js';

const NS = 'http://www.w3.org/2000/svg', LEVEL = ['None', 'Yellow', 'Amber', 'Red'], MODEL = { lightgbm: 'LightGBM', catboost: 'CatBoost', extra_trees: 'Extra Trees' };
const el = (t, a, txt) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; return e; };
export const signedMin = a => signed(Math.min(...a)), signedMax = a => signed(Math.max(...a));
const pct = v => `${(v * 100).toFixed(3)}%`;

// ---- one tooltip for every chart: any element with data-tip, by mouse, touch or keyboard ----
export function tooltips() {
  const box = document.body.appendChild(make('div', 'tip')); box.setAttribute('role', 'tooltip'); box.id = 'tip'; box.hidden = true;
  const show = (t, x, y) => {
    box.textContent = t; box.hidden = false;
    box.style.left = `${Math.max(8, Math.min(innerWidth - box.offsetWidth - 8, x - box.offsetWidth / 2))}px`; box.style.top = `${y - box.offsetHeight - 14 < 72 ? y + 18 : y - box.offsetHeight - 14}px`;
  }, hide = () => { box.hidden = true; };
  const over = e => { const t = e.target.closest?.('[data-tip]'); if (t) show(t.dataset.tip, e.clientX, e.clientY); else if (!e.target.closest?.('[data-hover]')) hide(); };
  addEventListener('pointermove', over); addEventListener('pointerdown', over);
  addEventListener('focusin', e => { const t = e.target.closest?.('[data-tip]'); if (t && e.target.matches(':focus-visible')) { const r = t.getBoundingClientRect(); show(t.dataset.tip, r.x + r.width / 2, r.y); } });
  addEventListener('focusout', hide); addEventListener('scroll', hide, { passive: true }); addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  return { show, hide };
}

// ---- waterfall: an ordinary day, plus or minus each reason, equals the forecast ----
export function waterfall(box, r) {
  const parts = [...r.reasons].sort((a, b) => Math.abs(b.points) - Math.abs(a.points)), rows = [];
  let at = r.base;
  rows.push({ name: 'An ordinary day', fact: 'Average over 60 past days', from: 0, to: at, value: one(r.base), kind: 'total' });
  for (const p of parts) { const to = at + p.points / 100; rows.push({ name: p.name, fact: p.fact, from: at, to, value: signed(p.points), kind: p.points < 0 ? 'down' : 'up' }); at = to; }
  rows.push({ name: 'This forecast', fact: '', from: 0, to: r.up, value: one(r.up), kind: 'total last' });
  const top = Math.max(0.04, ...rows.map(x => Math.max(x.from, x.to))), low = Math.min(0, ...rows.map(x => Math.min(x.from, x.to))), X = v => (v - low) / (top - low);
  box.replaceChildren(...rows.map((x, k) => {
    const li = make('li', x.kind), name = make('span', 'wf-name', x.name), track = make('div', 'wf-track'), bar = make('i'), a = X(Math.min(x.from, x.to)), b = X(Math.max(x.from, x.to));
    if (x.fact) name.append(make('small', '', x.fact));
    bar.style.left = pct(a); bar.style.width = `max(2px, ${pct(b - a)})`; track.append(bar);
    if (k < rows.length - 1) { const j = make('s'); j.style.left = pct(X(x.to)); track.append(j); }
    li.append(name, track, make('b', '', x.value));
    return li;
  }));
}

// ---- rain grid: a real table, coloured by the chance ----
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), lum = c => c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
export function shade(v) {
  const a = rgb(css('--heat0')), b = rgb(css('--heat1')), c = a.map((x, i) => Math.round(x + (b[i] - x) * Math.min(1, Math.max(0, v))));
  return { background: `rgb(${c})`, color: lum(c) > 0.179 ? '#000' : '#fff' };
}
const near = (list, v) => list.reduce((best, x, i) => Math.abs(x - v) < Math.abs(list[best] - v) ? i : best, 0);
export function rainGrid(table, g) {
  const top = Math.max(...g.up.flat()), c = near(g.mm, g.rain), r = near(g.mm, g.forecast), head = make('tr'), rows = [];
  head.append(make('td')); g.mm.forEach(mm => { const th = make('th', '', mm); th.scope = 'col'; head.append(th); });
  for (let y = g.mm.length - 1; y >= 0; y--) {
    const tr = make('tr'), th = make('th', '', g.mm[y]); th.scope = 'row'; tr.append(th);
    g.mm.forEach((mm, x) => {
      const v = g.up[y][x] / 1000, td = make('td', x === c && y === r ? 'here' : '', top < 100 ? (v * 100).toFixed(1) : Math.round(v * 100));
      Object.assign(td.style, shade(g.up[y][x] / top)); td.dataset.tip = `${mm} mm today and ${g.mm[y]} mm tomorrow: ${one(v)}`;
      tr.append(td);
    });
    rows.push(tr);
  }
  table.tHead.replaceChildren(head); table.tBodies[0].replaceChildren(...rows);
}

// ---- the three models on one scale ----
export function agreement(box, r) {
  const top = Math.max(0.1, Math.ceil(Math.max(...r.models.map(m => m.up)) * 10) / 10);
  box.replaceChildren(...[...r.models.map(m => ({ name: MODEL[m.name], up: m.up })), { name: 'Average', up: r.up, avg: true }].map(m => {
    const li = make('li', m.avg ? 'avg' : ''), t = make('div', 'ag-track'), d = make('i');
    d.style.left = pct(m.up / top); t.append(d); li.append(make('span', '', m.name), t, make('b', '', one(m.up)));
    return li;
  }));
}

// ---- beeswarm: every forecast in the sample as a dot, one row for each input ----
export function swarm(box, canvas, inputs, tip) {
  const H = matchMedia('(max-width:680px)').matches ? 64 : 42, w = canvas.parentElement.clientWidth, wide = H === 42, left = wide ? 268 : 0, plot = w - left - 14, ratio = Math.min(2, devicePixelRatio), n = inputs.length;
  const all = inputs.flatMap(i => i.points), lo = Math.floor(Math.min(...all) / 5) * 5, hi = Math.ceil(Math.max(...all) / 5) * 5, X = v => left + 7 + (v - lo) / (hi - lo) * (plot - 7), g = canvas.getContext('2d'), h = n * H + 30, dots = [];
  canvas.width = w * ratio; canvas.height = h * ratio; canvas.style.height = `${h}px`; box.style.setProperty('--row', `${H}px`);
  if (box.children.length !== n) box.replaceChildren(...inputs.map(i => { const li = make('li'); li.append(make('span', '', i.name), make('b', '', i.size.toFixed(1))); return li; }));
  g.scale(ratio, ratio); g.clearRect(0, 0, w, h);
  g.font = `13px ${css('--body')}`; g.textAlign = 'center'; g.fillStyle = css('--slate'); g.lineWidth = 1;
  const step = plot < 420 ? 10 : 5;
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) { const x = Math.round(X(v)) + 0.5; g.strokeStyle = css(v ? '--line' : '--ink'); g.globalAlpha = v ? 0.6 : 1; g.beginPath(); if (wide) { g.moveTo(x, 0); g.lineTo(x, n * H); } else for (let k = 1; k <= n; k++) { g.moveTo(x, k * H - 38); g.lineTo(x, k * H - 2); } g.stroke(); g.globalAlpha = 1; g.textAlign = !wide && x < 20 ? 'left' : 'center'; g.fillText(v > 0 ? `+${v}` : v < 0 ? `\u2212${-v}` : '0', !wide && x < 20 ? 0 : x, n * H + 20); }
  const c0 = rgb(css('--swarm0')), c1 = rgb(css('--swarm1'));
  inputs.forEach((inp, row) => {
    const rank = [...inp.value].sort((a, b) => a - b), place = v => { let a = 0, b = rank.length; while (a < b) { const m = (a + b) >> 1; rank[m] < v ? a = m + 1 : b = m; } const s = a; b = rank.length; while (a < b) { const m = (a + b) >> 1; rank[m] <= v ? a = m + 1 : b = m; } return (s + a) / 2 / rank.length; };
    const lowest = place(rank[0]), highest = place(rank.at(-1)), used = {}, mid = row * H + (wide ? H / 2 : H - 20), room = wide ? 16 : 13;
    inp.points.map((p, k) => [p, k]).sort((a, b) => a[0] - b[0]).forEach(([p, k]) => {
      const x = X(p), bin = Math.round(x / 3.4), c = used[bin] = (used[bin] ?? -1) + 1, q = highest > lowest ? (place(inp.value[k]) - lowest) / (highest - lowest) : 0.5;
      const y = mid + (c % 2 ? 1 : -1) * Math.ceil(c / 2) * Math.min(3.2, room / Math.max(1, Math.ceil(c / 2)));
      g.fillStyle = `rgb(${c0.map((v, i) => Math.round(v + (c1[i] - v) * q))})`; g.beginPath(); g.arc(x, y, 2.5, 0, 7); g.fill();
      dots.push([x, y, `${inp.name}: ${inp.value[k]}${inp.unit ? ' ' + inp.unit : ''}\n${signed(p)} points`]);
    });
  });
  canvas.onpointermove = canvas.onpointerdown = e => {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.x, y = e.clientY - r.y; let best = null, d = 144;
    for (const o of dots) { const q = (o[0] - x) ** 2 + (o[1] - y) ** 2; if (q < d) { d = q; best = o; } }
    if (best) tip.show(best[2], e.clientX, e.clientY); else tip.hide();
  };
  canvas.onpointerleave = tip.hide;
}

// ---- square plot with percent axes, for calibration and the hit rate curve ----
function frame(box, { xMax, yMax, x, y, label, step = 0.2, stepY = step }) {
  const w = Math.max(260, box.clientWidth), h = Math.min(400, Math.max(270, w * 0.72)), m = { l: 46, r: 14, t: 26, b: 46 }, s = el('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: 'img', 'aria-label': label });
  const X = v => m.l + v / xMax * (w - m.l - m.r), Y = v => h - m.b - v / yMax * (h - m.t - m.b);
  for (let v = 0; v <= yMax + 1e-9; v += stepY) s.append(el('line', { x1: m.l, x2: w - m.r, y1: Y(v), y2: Y(v), class: v ? 'grid' : 'axis' }), el('text', { x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, `${Math.round(v * 100)}%`));
  for (let v = 0; v <= xMax + 1e-9; v += step) s.append(el('text', { x: X(v), y: h - m.b + 20, 'text-anchor': v > xMax - 1e-6 ? 'end' : 'middle' }, `${Math.round(v * 100)}%`));
  s.append(el('text', { x: w - m.r, y: h - 6, 'text-anchor': 'end' }, x), el('text', { x: 0, y: 12 }, y));
  box.replaceChildren(s);
  return { s, X, Y };
}

export function calibration(box, bins) {
  const { s, X, Y } = frame(box, { xMax: 0.8, yMax: 1, x: 'What Colluvia said', y: 'How often it really went up', label: 'What Colluvia said against how often the warning really went up. The numbers are in the table below.' });
  s.append(el('line', { x1: X(0), y1: Y(0), x2: X(0.8), y2: Y(0.8), class: 'ideal' }), el('text', { x: X(0.8), y: Y(0.55) + 16, 'text-anchor': 'end' }, 'Exactly right'));
  s.append(el('path', { d: bins.map((b, i) => `${i ? 'L' : 'M'}${X(b.said)} ${Y(b.real)}`).join(''), class: 'series' }));
  for (const b of bins) { const g = el('g', { 'data-tip': `Said ${one(b.said)} on average\nWent up ${one(b.real)} of the time\n${count(b.n)} forecasts` }); g.append(el('circle', { cx: X(b.said), cy: Y(b.real), r: 16, fill: 'transparent' }), el('circle', { cx: X(b.said), cy: Y(b.real), r: 5, class: 'dot' })); s.append(g); }
}

export function hitCurve(box, curve, at, base) {
  const { s, X, Y } = frame(box, { xMax: 1, yMax: 1, stepY: 0.25, x: 'Warnings caught', y: 'Alarms that were right', label: `Alarms that were right against warnings caught, for every alert level. At the chosen level, ${one(at.right)} were right and ${one(at.caught)} were caught.` });
  s.append(el('line', { x1: X(0), x2: X(1), y1: Y(base), y2: Y(base), class: 'ideal' }), el('text', { x: X(0) + 6, y: Y(base) - 7 }, `Guessing: ${one(base)}`));
  s.append(el('path', { d: curve.map((c, i) => `${i ? 'L' : 'M'}${X(c.caught).toFixed(1)} ${Y(c.right).toFixed(1)}`).join(''), class: 'series' }));
  s.append(el('line', { x1: X(at.caught), x2: X(at.caught), y1: Y(0), y2: Y(at.right), class: 'drop' }), el('circle', { cx: X(at.caught), cy: Y(at.right), r: 7, class: 'dot' }));
  const right = at.caught > 0.6; s.append(el('text', { x: X(at.caught) + (right ? -2 : 12), y: Y(at.right) - 14, 'text-anchor': right ? 'end' : 'start', class: 'strong' }, `Alert at ${one(at.level)}`));
  const hit = el('rect', { x: X(0), y: Y(1), width: X(1) - X(0), height: Y(0) - Y(1), fill: 'transparent', 'data-tip': '' }); s.append(hit);
  hit.addEventListener('pointermove', e => { const r = s.getBoundingClientRect(), v = ((e.clientX - r.x) - X(0)) / (X(1) - X(0)), c = curve.reduce((a, b) => Math.abs(b.caught - v) < Math.abs(a.caught - v) ? b : a); hit.dataset.tip = `Alert at ${one(c.level)}\nCaught ${one(c.caught)}, right ${one(c.right)}`; });
}

export const dots = (box, n, label) => { box.setAttribute('aria-label', label); if (box.children.length !== 100) box.replaceChildren(...Array.from({ length: 100 }, () => make('i'))); [...box.children].forEach((d, k) => d.classList.toggle('on', k < n)); };

// ---- how well each method did ----
export function scores(table, m, key, base) {
  const name = { 'Soft voting': 'Colluvia (three models averaged)', Stacking: 'Three models, stacked', 'Same as today': 'Assume nothing changes' }, list = Object.entries(m).sort((a, b) => b[1][key] - a[1][key]), top = list[0][1][key];
  table.tBodies[0].replaceChildren(...list.map(([k, v]) => {
    const tr = make('tr', k === 'Soft voting' ? 'ours' : ''), th = make('th', '', name[k] || k), td = make('td'), d = make('div'), i = make('i'); th.scope = 'row'; i.style.width = `calc((100% - 58px) * ${(v[key] / top).toFixed(4)})`;
    d.append(i, v[key].toFixed(3)); td.append(d); td.dataset.tip = `${name[k] || k}: ${v[key].toFixed(3)}\n${(v[key] / base).toFixed(1)} times better than guessing`; tr.append(th, td); return tr;
  }));
}

export function mixups(table, c) {
  const head = make('tr'); head.append(make('td')); LEVEL.forEach((n, k) => { const th = make('th'); th.scope = 'col'; th.append(make('i', 'l' + k), n); head.append(th); });
  table.tHead.replaceChildren(head);
  table.tBodies[0].replaceChildren(...c.map((row, a) => {
    const sum = row.reduce((s, v) => s + v, 0), tr = make('tr'), th = make('th'); th.scope = 'row'; th.append(make('i', 'l' + a), LEVEL[a]); tr.append(th);
    row.forEach((v, b) => { const td = make('td', a === b ? 'same' : '', v / sum >= 0.995 ? '>99%' : v && v / sum < 0.005 ? '<1%' : Math.round(v / sum * 100) + '%'); Object.assign(td.style, shade(v / sum)); td.dataset.tip = `Really ${LEVEL[a]}, forecast ${LEVEL[b]}\n${count(v)} of ${count(sum)} forecasts`; tr.append(td); });
    return tr;
  }));
}

// ---- how it works: thirty days of warnings and rain on one time axis ----
export function thirty(box, r, date) {
  const n = r.history.rain.length, w = Math.max(280, box.clientWidth), h = 214, gap = 2, bw = (w - 44) / (n + 1), top = Math.max(20, r.forecast, ...r.history.rain), s = el('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: 'img', 'aria-label': `The last 30 days: ${r.history.level.filter(v => v).length} days under a warning, ${r.history.rain.reduce((a, b) => a + b, 0)} mm of rain. ${r.forecast} mm forecast for tomorrow.` });
  const Y = v => 178 - v / top * 112;
  s.append(el('text', { x: 0, y: 12 }, 'Official level'), el('text', { x: 0, y: 58 }, 'Rain in a day'));
  for (const v of [top / 2, top]) s.append(el('line', { x1: 0, x2: w - 44, y1: Y(v), y2: Y(v), class: 'grid' }), el('text', { x: w, y: Y(v) + 4, 'text-anchor': 'end' }, `${Math.round(v)} mm`));
  for (let k = 0; k <= n; k++) {
    const x = k * bw, soon = k === n, mm = soon ? r.forecast : r.history.rain[k], hgt = 178 - Y(mm), g = el('g', { 'data-tip': `${date(k - n + 1)}\n${soon ? `${Math.round(mm)} mm forecast` : `${mm} mm of rain\n${r.history.level[k] ? LEVEL[r.history.level[k]] + ' warning' : 'No warning'}`}` });
    if (!soon) g.append(el('rect', { x, y: 20, width: bw - gap, height: 16, rx: 3, class: 'f' + r.history.level[k] }));
    if (hgt > 0) g.append(el('path', { d: hgt > 4 ? `M${x} 178V${178 - hgt + 3}q0 -3 3 -3h${Math.max(0, bw - gap - 6)}q3 0 3 3V178z` : `M${x} 178v${-hgt}h${bw - gap}v${hgt}z`, class: soon ? 'soon' : 'rainbar' }));
    g.append(el('rect', { x, y: 18, width: bw, height: 164, fill: 'transparent' })); s.append(g);
  }
  s.append(el('line', { x1: 0, x2: w - 44, y1: 178.5, y2: 178.5, class: 'axis' }));
  for (const [k, t, a] of [[0, date(1 - n), 'start'], [n - 1, 'Today', 'end'], [n, 'Tomorrow', 'start']]) s.append(el('text', { x: k === n ? n * bw - 2 : k ? n * bw - 8 : 0, y: 198, 'text-anchor': a }, t));
  box.replaceChildren(s);
}

export function votes(box, r) {
  box.replaceChildren(...[...r.models.map(m => ({ name: MODEL[m.name], p: m.p, up: m.up })), { name: 'Average', p: r.p, up: r.up, avg: true }].map(m => {
    const li = make('li', m.avg ? 'avg' : ''), bar = make('div', 'split');
    m.p.forEach((v, k) => { if (v < 0.002) return; const i = make('i', `l${k}${k > r.level ? ' above' : ''}`); i.style.flexGrow = v; i.dataset.tip = `${m.name}\n${LEVEL[k]}: ${one(v)}`; bar.append(i); });
    li.append(make('span', '', m.name), bar, make('b', '', say(m.up)));
    return li;
  }));
}
