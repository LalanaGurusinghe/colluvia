// Small helpers shared by the page scripts.
export const $ = id => document.getElementById(id);
export const make = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };
export const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
export const store = { get(k) { try { return localStorage[k]; } catch { return null; } }, set(k, v) { try { localStorage[k] = v; } catch { /* private window */ } } };
export const say = v => v >= 0.995 ? 'over 99%' : v >= 0.01 ? Math.round(v * 100) + '%' : v > 0 ? '<1%' : '0%';
export const one = v => (Math.round(v * 1000) / 10).toFixed(1) + '%';
export const count = n => n.toLocaleString('en-GB');
export const signed = v => (v > 0 ? '+' : v < 0 ? '\u2212' : '') + Math.abs(v).toFixed(1);
export const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }), SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
export const asDate = s => new Date(s + 'T00:00:00Z'), after = (s, n = 1) => new Date(asDate(s).getTime() + n * 864e5);

export async function ask(url, body) {
  let r;
  try { r = await fetch(url, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new Error('Colluvia has stopped running. Start it again with "python app.py", then reload this page.'); }
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(typeof j.detail === 'string' ? j.detail : 'The forecast could not be worked out. Reload the page and try again.'), { data: j }); }
  return r.json();
}
