// The three sections below the map: why it says that, how good it is, and how it works.
import { $, make, say, one, count, SHORT, DATE, asDate, after, ask } from './util.js';
import * as C from './charts.js';

const LEVELS_OF_ALERT = [0.01, 0.02, 0.03, 0.04, 0.05, null, 0.08, 0.1, null, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5];   // the two blanks are the app's own cut-offs
let Y, tip, now = null, grid = null, asked = 0, alerts, curve, bins, shown = {};

const list = (id, ...items) => $(id).replaceChildren(...items);
const lead = (id, big, txt) => list(id, make('strong', '', big), txt);

// ---- why it says that ----
function drawWhy() {
  const { r, D, place, live } = now, red = r.level === 3, top = Math.max(...r.models.map(m => m.up)), low = Math.min(...r.models.map(m => m.up)), gap = Math.round((top - low) * 100);
  $('why-head').textContent = red ? `${place.name} is already at Red` : `Why ${place.name} gets ${say(r.up)}`;
  $('why-lead').textContent = red ? 'Red is the highest level, so the warning can\'t go up and there is nothing to explain. Choose another division.' : `This is the forecast made ${live ? 'today' : 'on ' + DATE.format(asDate(D.day))} for the next day. An ordinary day starts at ${one(r.base)}. Each reason moves it up or down, and the bars add up to the forecast.`;
  $('why-charts').hidden = red;
  if (red) return;
  C.waterfall($('waterfall'), r); C.agreement($('agree'), r);
  $('agree-text').textContent = gap >= 20 ? `They are ${gap} points apart, so treat this forecast with extra care.` : gap >= 5 ? `They are ${gap} points apart, which is normal for a raised chance.` : 'They agree closely.';
}
async function loadGrid() {
  if (!now || now.r.level === 3 || !shown.why) return;
  const me = ++asked, key = `${now.day}|${now.place.id}`;
  if (grid?.key !== key) {
    $('rain-grid').setAttribute('aria-busy', true);
    try { const g = await ask(`/api/rain-grid?day=${now.day}&division=${encodeURIComponent(now.place.id)}`); if (me !== asked) return; grid = { ...g, key }; }
    catch (e) { if (me === asked) $('grid-text').textContent = e.message; return; }
    finally { if (me === asked) $('rain-grid').removeAttribute('aria-busy'); }
  }
  C.rainGrid($('rain-grid'), grid);
  const dry = grid.up[0][0] / 1000, wet = grid.up.at(-1).at(-1) / 1000, real = grid.now;
  $('grid-text').textContent = `With no rain today and none forecast, the chance would be ${say(dry)} instead of ${say(real)}. With 150 mm on both days it would be ${say(wet)}.`;
  $('grid-note').textContent = `The ringed square is the closest to the real day: ${Math.round(grid.rain)} mm fallen and ${Math.round(grid.forecast)} mm forecast.`;
}
function drawSwarm() {
  C.swarm($('swarm'), $('swarm-dots'), Y.xai.inputs, tip);
  $('swarm-table').tBodies[0].replaceChildren(...Y.xai.inputs.map(i => { const tr = make('tr'), th = make('th', '', i.name); th.scope = 'row'; tr.append(th, ...[i.size.toFixed(1), C.signedMin(i.points), C.signedMax(i.points)].map(t => make('td', '', t))); return tr; }));
}

// ---- how good is it ----
function count2026() {
  const n = Y.up.length, order = Y.up.map((v, k) => k).sort((a, b) => Y.up[b] - Y.up[a]), rose = k => Y.next[k] > Y.today[k], total = order.reduce((s, k) => s + rose(k), 0);
  let hit = 0; const all = [];
  order.forEach((k, i) => { hit += rose(k); if (i + 1 === n || Y.up[order[i + 1]] < Y.up[k]) all.push({ level: Y.up[k] / 1000, raised: i + 1, hit, caught: hit / total, right: hit / (i + 1) }); });
  curve = all.filter(c => c.raised >= 10); alerts = { n, total, all };
  const edges = [0, 0.01, 0.03, 0.06, 0.1, 0.15, 0.2, 0.3, 0.4, 0.6, 1.001];
  bins = edges.slice(1).map((e, i) => { const g = { n: 0, said: 0, real: 0, from: edges[i], to: e }; Y.up.forEach((v, k) => { v /= 1000; if (v >= edges[i] && v < e) { g.n++; g.said += v; g.real += rose(k); } }); g.said /= g.n; g.real /= g.n; return g; });
}
const atLevel = v => alerts.all.filter(c => c.level >= v - 1e-9).at(-1);
function drawAlert() {
  const v = LEVELS_OF_ALERT[+$('alert').value], a = { ...atLevel(v), level: v }, days = Y.days.length, false100 = 100 - Math.round(a.right * 100);
  $('alert').style.setProperty('--p', `${$('alert').value / (LEVELS_OF_ALERT.length - 1) * 100}%`);
  $('alert').setAttribute('aria-valuetext', `${one(v)}: ${count(a.raised)} alarms, ${a.hit} of ${alerts.total} warnings caught`);
  $('alert-out').textContent = one(v);
  $('alert-name').textContent = v === Y.high ? 'This is what the app calls a high chance.' : v === Y.raised ? 'This is what the app calls a raised chance.' : '\u00a0';
  C.dots($('dots-caught'), Math.round(a.caught * 100), `${Math.round(a.caught * 100)} of 100 dots filled`); C.dots($('dots-right'), Math.round(a.right * 100), `${Math.round(a.right * 100)} of 100 dots filled`);
  lead('cap-caught', `${Math.round(a.caught * 100)} in 100 caught`, `${count(a.hit)} of the ${count(alerts.total)} times a warning went up. ${count(alerts.total - a.hit)} were missed.`);
  lead('cap-right', `${Math.round(a.right * 100)} in 100 right`, `${false100 ? `The other ${false100} were false alarms.` : 'None were false alarms.'} That is ${(a.raised / days).toFixed(1)} alarms a day across 108 divisions.`);
  C.hitCurve($('curve'), curve, a, alerts.total / alerts.n);
}
function drawGood() {
  const m = Y.metrics, key = document.querySelector('#score-by [aria-pressed=true]').dataset.key, up = key === 'ap_up', ci = m.ci[up ? 'up' : 'amber'].map(v => v.toFixed(2));
  drawAlert(); C.calibration($('calibration'), bins);
  $('bins').tBodies[0].replaceChildren(...bins.map(b => { const tr = make('tr'), th = make('th', '', `${Math.round(b.from * 100)}% to ${Math.min(100, Math.round(b.to * 100))}%`); th.scope = 'row'; tr.append(th, ...[count(b.n), one(b.said), one(b.real)].map(t => make('td', '', t))); return tr; }));
  C.scores($('scores'), m.table, key, up ? m.base_up : m.base_amber); C.mixups($('mixups'), m.confusion);
  $('score-text').textContent = up ? `Only ${m.escalation_days} days of 2026 had a rise, so the score is uncertain: 95% of resamples fall between ${ci[0]} and ${ci[1]}. Averaging was chosen over stacking on 2023 to 2025 alone, so 2026 had no say in it.` : `Tomorrow's level is mostly today's level, so every method scores well here. 95% of resamples fall between ${ci[0]} and ${ci[1]}.`;
}

// ---- how it works ----
function drawHow() {
  const { r, D, place, live } = now, above = Y.levels.slice(r.level + 1);
  $('how-lead').textContent = `Follow one real forecast through every step: ${place.name}, ${live ? 'today' : DATE.format(asDate(D.day))}. Change the division or day and this changes too.`;
  C.thirty($('thirty'), r, k => SHORT.format(after(D.day, k))); C.votes($('votes'), r);
  $('sum-text').textContent = r.level === 3 ? 'Today is already Red, so there is no higher level to add up.' : `Today's level is ${r.level ? Y.levels[r.level] : 'none'}, so the chance of going up is the outlined part of the average: ${above.map(n => n.toLowerCase()).join(' + ')} = ${one(r.up)}.`;
}

const drawAll = () => { if (shown.why) drawSwarm(); if (shown.good) drawGood(); if (!now) return; drawWhy(); loadGrid(); if (shown.how) drawHow(); };

/** A new forecast has been explained: show it in the sections too. */
export function follow(r, D, place, live) {
  now = { r, D, place, live, day: live ? 'live' : D.day };
  drawWhy(); if (shown.why) loadGrid(); if (shown.how) drawHow();
  for (const s of document.querySelectorAll('.pick')) s.value = $('division').value;
}
export const redraw = drawAll;

export function startSections(year, pick) {
  Y = year; tip = C.tooltips(); LEVELS_OF_ALERT[5] = Y.raised; LEVELS_OF_ALERT[8] = Y.high; count2026();
  for (const s of document.querySelectorAll('.pick')) { s.append(...[...$('division').children].map(g => g.cloneNode(true))); s.onchange = () => pick(+s.value); }
  $('alert').max = LEVELS_OF_ALERT.length - 1; $('alert').value = 8; $('alert').oninput = drawAlert;
  $('score-by').onclick = e => { const b = e.target.closest('button'); if (!b) return; for (const x of $('score-by').children) x.setAttribute('aria-pressed', x === b); drawGood(); };

  // draw a section just before it is seen
  const names = { why: 'why', results: 'good', method: 'how' }, first = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; first.unobserve(e.target); shown[names[e.target.id]] = true; document.fonts.ready.then(drawAll); }), { rootMargin: '600px' });
  // mark the section being read in the menu
  const links = [...document.querySelectorAll('.sections a')], mark = () => {
    const at = ['method', 'results', 'why'].find(id => $(id).getBoundingClientRect().top < innerHeight * 0.45) || 'top';
    links.forEach(a => a.hash === '#' + at ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
  };
  Object.keys(names).forEach(id => first.observe($(id)));
  addEventListener('scroll', mark, { passive: true }); mark();
  const all = () => { for (const k of Object.values(names)) shown[k] = true; };
  const go = id => { if (id !== 'top' && !(shown.why && shown.good && shown.how)) { all(); drawAll(); } $(id).scrollIntoView(); const h = $(id).querySelector('h2,h1'); if (id !== 'top') { h.tabIndex = -1; h.focus({ preventScroll: true }); } };
  addEventListener('click', e => { const a = e.target.closest('a[href^="#"]'); if (!a || a.className === 'skip') return; e.preventDefault(); if ($('menu').matches(':popover-open')) $('menu').hidePopover(); go(a.hash.slice(1)); });
  let t, w = innerWidth; addEventListener('resize', () => { if (innerWidth === w) return; w = innerWidth; clearTimeout(t); t = setTimeout(drawAll, 150); });
  return { go, all };
}
