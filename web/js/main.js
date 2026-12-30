import { createScene } from './scene.js';

const $ = id => document.getElementById(id), make = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const say = v => v >= 0.995 ? 'over 99%' : v >= 0.01 ? Math.round(v * 100) + '%' : v > 0 ? '<1%' : '0%';
const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }), SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const asDate = s => new Date(s + 'T00:00:00Z'), after = s => new Date(asDate(s).getTime() + 864e5);

const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), store = { get(k) { try { return localStorage[k]; } catch { return null; } }, set(k, v) { try { localStorage[k] = v; } catch { /* private window */ } } };
let Y, N, D, scene, live = null, playing = null, asked = 0, real = null;
const state = { i: 0, d: 0, live: false, whatif: false };

const dayData = () => {
  if (state.live) return { ...live, up: live.up.map(v => v / 1000), next: null };
  const cut = a => a.slice(state.d * N, state.d * N + N);
  return { day: Y.days[state.d], up: cut(Y.up).map(v => v / 1000), p: Y.p.map(cut), today: cut(Y.today), next: cut(Y.next), rain: cut(Y.rain), forecast: cut(Y.forecast) };
};

function notice(text, ms) {
  const s = $('status');
  s.hidden = !text; s.textContent = text || '';
  clearTimeout(notice.t);
  if (text && ms) notice.t = setTimeout(() => { s.hidden = true; }, ms);
}

async function ask(url, body) {
  let r;
  try { r = await fetch(url, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new Error('KanduWatch has stopped running. Start it again with "python app.py", then reload this page.'); }
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(typeof j.detail === 'string' ? j.detail : 'The forecast could not be worked out. Reload the page and try again.'); }
  return r.json();
}

// ---- panel --------------------------------------------------------------------------------------
function showAnswer(level, up, p) {
  const c = $('chance'), next = SHORT.format(after(D.day));
  c.classList.toggle('words', level === 3);
  c.textContent = level === 3 ? 'Already Red' : say(up);
  $('chance-text').textContent = level === 3 ? 'Red is the highest level, so it can\'t go up.' : level ? `chance it goes above ${Y.levels[level]} on ${next}` : `chance of a warning on ${next}`;
  const names = Y.levels, split = $('split'), legend = $('legend');
  if (!split.children.length) names.forEach((n, k) => { split.append(make('i', 'l' + k)); const li = make('li'); li.append(make('i', 'l' + k), n, make('b')); legend.append(li); });
  p.forEach((v, k) => { split.children[k].style.flexGrow = v; split.children[k].style.display = v < 0.002 ? 'none' : ''; legend.children[k].lastChild.textContent = say(v); });
  const next1 = D.next && !state.whatif ? D.next[state.i] : null;
  $('outcome').textContent = next1 == null ? '' : next1 > level ? `What happened: the warning went up to ${names[next1]}.` : next1 < level ? `What happened: it went down to ${next1 ? names[next1] : 'no warning'}.` : `What happened: it stayed at ${next1 ? names[next1] : 'no warning'}.`;
}

function showWhy(list) {
  const box = $('why');
  $('why-title').hidden = $('why-note').hidden = !list.length;
  box.replaceChildren(...[...list].sort((a, b) => Math.abs(b.points) - Math.abs(a.points)).map((r, _, all) => {
    const li = make('li'), bar = make('div', 'bar'), i = make('i', r.points < 0 ? 'less' : '');
    i.style.transform = `scaleX(${Math.abs(r.points) / Math.max(5, Math.abs(all[0].points))})`;
    bar.append(i); li.append(make('span', '', r.name), make('b', '', (r.points > 0 ? '+' : r.points < 0 ? '\u2212' : '') + Math.abs(r.points)), bar);
    return li;
  }));
}

async function explain() {
  const me = ++asked, id = Y.divisions[state.i].id, day = state.live ? 'live' : D.day;
  try {
    const r = await ask(`/api/explain?day=${day}&division=${encodeURIComponent(id)}`);
    if (me !== asked) return;
    real = r;
    setForm(r);
    showAnswer(r.level, r.up, r.p); showWhy(r.reasons);
  } catch (e) { if (me === asked) notice(e.message); }
}

let wait;
function guess() {
  const level = +new FormData($('whatif')).get('level'), rain = +$('rain').value, forecast = +$('fc').value;
  labelForm();
  clearTimeout(wait);
  wait = setTimeout(async () => {
    const me = ++asked;
    try {
      const r = await ask('/api/predict', { day: state.live ? 'live' : D.day, division: Y.divisions[state.i].id, level, rain, forecast });
      if (me !== asked) return;
      showAnswer(r.level, r.up, r.p); showWhy(r.reasons);
      const place = Y.divisions[state.i].district, up = [...D.up], today = [...D.today];
      up[state.i] = r.up; today[state.i] = level;
      scene?.setDay({ up, today, next: null, rain: D.rain.map((v, k) => Y.divisions[k].district === place ? rain : v) });
    } catch (e) { if (me === asked) notice(e.message); }
  }, 70);
}
const labelForm = () => { for (const [a, b] of [['rain', 'rain-out'], ['fc', 'fc-out']]) { $(a).style.setProperty('--p', `${$(a).value / $(a).max * 100}%`); $(b).textContent = `${$(a).value} mm`; $(a).setAttribute('aria-valuetext', `${$(a).value} millimetres`); } };
function setForm(r) { $('whatif').querySelector(`[value="${r.level}"]`).checked = true; $('rain').value = r.rain; $('fc').value = r.forecast; labelForm(); }

function tab(whatif) {
  state.whatif = whatif;
  for (const [id, on] of [['tab-forecast', !whatif], ['tab-whatif', whatif]]) { $(id).setAttribute('aria-selected', on); $(id).tabIndex = on ? 0 : -1; }
  $('view').setAttribute('aria-labelledby', whatif ? 'tab-whatif' : 'tab-forecast');
  $('whatif').hidden = !whatif;
  if (real) { setForm(real); showAnswer(real.level, real.up, real.p); showWhy(real.reasons); }
  if (whatif) stop();
  scene?.setDay(D);
}

// ---- day and division -----------------------------------------------------------------------------
function showDay(quick) {
  D = dayData();
  const up = D.next ? D.next.filter((v, k) => v > D.today[k]).length : null, on = D.today.filter(v => v > 0).length;
  $('date').textContent = DATE.format(asDate(D.day));
  $('day-note').textContent = `${on ? on + ' of 108 divisions under a warning' : 'No warnings in force'}${up == null ? `. Loaded at ${live.loaded}.` : up ? `. ${up} went up the next day.` : '. None went up the next day.'}`;
  $('day').value = state.d; $('day').setAttribute('aria-valuetext', DATE.format(asDate(D.day)));
  scene?.setDay(D);
  const q = D.up[state.i];
  showAnswer(D.today[state.i], q, D.p.map(a => a[state.i] / 1000));
  const order = D.up.map((v, k) => k).filter(k => D.today[k] < 3).sort((a, b) => D.up[b] - D.up[a]).slice(0, innerWidth <= 1020 || innerHeight > 880 ? 6 : innerHeight > 790 ? 5 : 3);
  const list = $('rank');
  if (list.children.length !== order.length) list.replaceChildren(...order.map(() => { const li = make('li'), b = make('button'); b.type = 'button'; b.append(make('span'), make('b')); li.append(b); return li; }));
  order.forEach((k, n) => { const b = list.children[n].firstChild; b.dataset.i = k; b.firstChild.textContent = Y.divisions[k].name; b.lastChild.textContent = say(D.up[k]); b.setAttribute('aria-current', k === state.i); b.setAttribute('aria-label', `${Y.divisions[k].name}, ${Y.divisions[k].district}, ${say(D.up[k])}`); });
  drawBars();
  if (!quick) { explain(); if (!state.live) history.replaceState(null, '', `#day=${D.day}&division=${encodeURIComponent(Y.divisions[state.i].id)}`); }
}
function pick(i, look) { state.i = i; $('division').value = i; scene?.select(i, look); if (state.whatif) tab(false); showDay(); }

// ---- timeline ---------------------------------------------------------------------------------------
let mean, rose;
function drawBars() {
  const c = $('bars'), r = Math.min(2, devicePixelRatio), w = c.clientWidth, h = c.clientHeight, n = Y.days.length;
  if (c.width !== Math.round(w * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); }
  const g = c.getContext('2d'), ink = css('--ink'), bar = css('--bar'), pad = 6, step = (w - 12) / (n - 1), top = Math.max(...mean);
  g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h);
  for (let k = 0; k < n; k++) {
    const x = pad + k * step, b = Math.max(1.5, mean[k] / top * (h - 14));
    g.fillStyle = !state.live && k === state.d ? ink : bar;
    g.fillRect(x - step * 0.36, h - 8 - b, Math.max(1, step * 0.72), b);
    if (rose[k]) { g.beginPath(); g.fillStyle = ink; g.arc(x, h - 3, 1.1 + Math.min(1.7, rose[k] / 20), 0, 7); g.fill(); }
  }
  $('day').style.opacity = state.live ? 0 : 1;
}
function months() {
  const box = $('months'), w = $('bars').clientWidth, few = w < 560;
  box.replaceChildren(...Y.days.map((d, k) => [d, k]).filter(([d]) => d.endsWith('-01') && (!few || (+d.slice(5, 7)) % 3 === 1)).map(([d, k]) => { const s = make('span', '', new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' }).format(asDate(d))); s.style.left = `${6 + k * (w - 12) / (Y.days.length - 1)}px`; return s; }));
}
function stop() { scene?.spin(false); clearInterval(playing); playing = null; $('play').setAttribute('aria-pressed', false); $('play').setAttribute('aria-label', 'Play the year'); }
function play() {
  if (playing) { stop(); explain(); return; }
  if (state.whatif) tab(false);
  state.live = false;
  if (state.d >= Y.days.length - 1) state.d = 0;
  scene?.spin(true); $('play').setAttribute('aria-pressed', true); $('play').setAttribute('aria-label', 'Pause');
  $('why').replaceChildren(); showWhy([]);
  playing = setInterval(() => { if (state.d >= Y.days.length - 1) { stop(); showDay(); return; } state.d++; showDay(true); }, 260);
}

async function goLive() {
  const b = $('live');
  if (b.getAttribute('aria-busy') === 'true') return;
  stop(); if (state.whatif) tab(false);
  b.setAttribute('aria-busy', true); b.textContent = 'Getting today\'s data';
  notice('Reading the newest DMC bulletins and rain. This can take half a minute.');
  try { live = await ask('/api/live'); state.live = true; showDay(); notice(live.new_bulletins ? '' : `Loaded. No landslide bulletin has been posted since ${SHORT.format(asDate(Y.days.at(-1)))}.`, 7000); }
  catch (e) { notice(e.message, 12000); }
  b.removeAttribute('aria-busy'); b.textContent = 'Get today\'s forecast';
}

// ---- results section --------------------------------------------------------------------------------
function results(m) {
  const h = m.flags.High, dots = (id, n, label) => { const box = $(id); box.setAttribute('aria-label', label); box.replaceChildren(...Array.from({ length: 100 }, (_, k) => make('i', k < n ? 'on' : ''))); };
  const caught = Math.round(h.recall * 100), right = Math.round(h.precision * 100);
  dots('dots-caught', caught, `${caught} of 100 dots filled`); dots('dots-right', right, `${right} of 100 dots filled`);
  const cap = (id, big, txt) => $(id).replaceChildren(make('strong', '', big), txt);
  cap('cap-caught', `${caught} in 100 caught`, 'When a warning really went up, this many had a high chance the day before.');
  cap('cap-right', `${right} in 100 right`, 'When the chance was high, this many really went up. The rest were false alarms.');
  const show = { 'Soft voting': 'KanduWatch (three models averaged)', 'Logistic regression': 'Logistic regression', 'Decision tree': 'Decision tree', 'Same as today': 'Assume nothing changes' }, top = m.table['Soft voting'].ap_up;
  $('scores').tBodies[0].replaceChildren(...Object.entries(show).map(([k, name]) => {
    const v = m.table[k].ap_up, tr = make('tr', k === 'Soft voting' ? 'ours' : ''), th = make('th', '', name), td = make('td'), d = make('div'), i = make('i');
    th.scope = 'row'; i.style.width = `${v / top * 78}%`; d.append(i, v.toFixed(3)); td.append(d); tr.append(th, td); return tr;
  }));
}

// ---- start ------------------------------------------------------------------------------------------
async function start() {
  Y = await ask('/api/year'); N = Y.divisions.length;
  const n = Y.days.length;
  mean = Array.from({ length: n }, (_, k) => { let s = 0; for (let i = 0; i < N; i++) s += Y.up[k * N + i]; return s / N; });
  rose = Array.from({ length: n }, (_, k) => { let s = 0; for (let i = 0; i < N; i++) s += Y.next[k * N + i] > Y.today[k * N + i]; return s; });
  const groups = {};
  Y.divisions.forEach((d, i) => { const g = groups[d.district] ??= Object.assign(document.createElement('optgroup'), { label: d.district }); g.append(new Option(d.name, i)); });
  $('division').append(...Object.values(groups));
  $('levels').append(...['None', 'Yellow', 'Amber', 'Red'].map((t, k) => { const l = make('label', '', t), i = make('input'); Object.assign(i, { type: 'radio', name: 'level', value: k }); l.append(i); return l; }));
  $('day').max = n - 1;
  const h = new URLSearchParams(location.hash.slice(1)), at = Y.divisions.findIndex(d => d.id === (h.get('division') || 'RATNAPURA|RATNAPURA')), dd = Y.days.indexOf(h.get('day') || '2026-10-22');
  state.i = Math.max(0, at); state.d = Math.max(0, dd); $('division').value = state.i;
  results(Y.metrics); months(); showDay();

  const quality = new URLSearchParams(location.search).get('picture') || store.get('kwPicture') || 'auto', night = () => document.documentElement.dataset.theme === 'night';
  const lookButton = () => $('look').setAttribute('aria-label', night() ? 'Switch to day' : 'Switch to night');
  lookButton(); $('quality').value = quality;
  const onTier = t => { document.documentElement.classList.toggle('plainer', t === 'light'); $('quality-now').textContent = `Now showing: ${t}. Automatic lowers the quality if the map runs slowly.`; };
  try {
    scene = await createScene({ canvas: $('scene'), labels: $('labels'), divisions: Y.divisions, onPick: i => pick(i), onLost: () => notice('The 3D map has stopped. Reload the page to bring it back. The forecast still works.'), onTier, reduced, look: night() ? 'night' : 'day', graphics: quality });
    const fit = () => {
      const wide = innerWidth > 1020, box = q => document.querySelector(q);
      scene.resize(wide ? { left: box('.panel').offsetWidth + 12, right: box('.side').offsetWidth + 12, top: 68, bottom: box('.time').offsetHeight + 12 } : { top: 56 }); months(); drawBars();
    };
    fit(); addEventListener('resize', fit);
    scene.select(state.i, false); scene.setDay(D);
    window.kandu = scene;
  } catch (e) { console.error(e); notice('The 3D map could not start in this browser. The forecast, timeline and ranking still work.'); $('motion').hidden = $('gear').hidden = document.querySelector('.cam').hidden = true; document.documentElement.classList.add('plainer'); }
  $('boot').hidden = true;
  const weather = on => { $('motion').setAttribute('aria-pressed', !on); $('motion').textContent = on ? 'Hide the weather' : 'Show the weather'; scene.showWeather(on); };
  if (reduced && scene) weather(false);

  $('look').onclick = () => { const t = night() ? 'day' : 'night'; document.documentElement.dataset.theme = t; store.set('kwTheme', t); lookButton(); scene?.setLook(t); drawBars(); };
  $('quality').onchange = e => { store.set('kwPicture', e.target.value); scene.setGraphics(e.target.value); };
  document.querySelector('.cam').onclick = e => { const b = e.target.closest('button'); if (b) scene?.camera(b.dataset.cam); };
  $('division').onchange = e => pick(+e.target.value);
  $('rank').onclick = e => { const b = e.target.closest('button'); if (b) pick(+b.dataset.i); };
  $('day').oninput = e => { stop(); state.live = false; if (state.whatif) tab(false); state.d = +e.target.value; showDay(true); };
  $('day').onchange = () => showDay();
  $('play').onclick = play; $('live').onclick = goLive;
  $('motion').onclick = e => weather(e.target.getAttribute('aria-pressed') === 'true');
  $('tab-forecast').onclick = () => tab(false); $('tab-whatif').onclick = () => tab(true);
  document.querySelector('.tabs').onkeydown = e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { tab(!state.whatif); $(state.whatif ? 'tab-whatif' : 'tab-forecast').focus(); } };
  $('whatif').oninput = guess;
  $('whatif').onsubmit = e => e.preventDefault();
  $('whatif').onreset = e => { e.preventDefault(); tab(true); };
}
start().catch(e => { console.error(e); notice(e.message); });
