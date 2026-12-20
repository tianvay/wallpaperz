// live.js: what the venues publish today, read from their own web pages. The pages allow no other site to read them
// (no CORS), so the app downloads them on request ("mocha:fetch:<url>", source/WebFetch.cs) and posts them back; here
// they are taken apart. Outside the app (the browser preview) nothing arrives and the HUD keeps its fixed facts.
// ?webtest serves saved copies from data/_web_*.html for a test.
import { Q } from './base.js';

export const WEB = { shard: null, tate: null, globe: null };
const SRC = {
  shard: 'https://www.theviewfromtheshard.com/',
  tate: 'https://www.tate.org.uk/whats-on/tate-modern',
  globe: 'https://www.shakespearesglobe.com/whats-on/',
};
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const mon = (s) => MONTHS.findIndex((m) => s.toLowerCase().startsWith(m.slice(0, 3)));
const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

// "20 December - 3 January", "19 - 20 February", "9 January", "Until 3 May 2027": [from, to] as UTC day numbers
// round today (a range without a year is the one that holds today, or the next to come)
function range(s, today) {
  const m = s.replace(/[–—]/g, '-').match(/(\d{1,2})(?:\s+([A-Za-z]+))?(?:\s+(\d{4}))?\s*(?:-\s*(\d{1,2})\s+([A-Za-z]+)(?:\s+(\d{4}))?)?/);
  if (!m) return null;
  const [, d1, m1, y1, d2, m2, y2] = m;
  const day = (y, mo, d) => Date.UTC(y, mo, d) / 864e5;
  const ty = new Date(today * 864e5).getUTCFullYear();
  const mo2 = mon(m2 || m1 || ''), mo1 = m1 ? mon(m1) : mo2;
  if (mo1 < 0 || mo2 < 0) return null;
  for (const y of [ty - 1, ty, ty + 1]) {
    const a = day(+(y1 || y), mo1, +d1);
    let b = d2 ? day(+(y2 || y1 || y), mo2, +d2) : a;
    if (b < a) b = day(+(y2 || y1 || y) + 1, mo2, +d2);
    if (b >= today && a - today < 200) return [a, b];
  }
  return null;
}

const PARSE = {
  shard(html) {
    const h = html.match(/HOURS TODAY:\s*<strong>\s*(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})/i);
    const c = /HOURS TODAY:\s*<strong>\s*closed/i.test(html);
    const s = html.match(/Sunset today at[\s\S]{0,600}?(\d{1,2}:\d{2})/i);
    return { hours: h ? [+h[1] + h[2] / 60, +h[3] + h[4] / 60] : null, closed: c, sunset: s ? s[1] : null };
  },
  tate(html) {
    const d = new DOMParser().parseFromString(html, 'text/html'), out = [], seen = new Set();
    for (const t of d.querySelectorAll('.event-card-text__title')) {
      let card = t; while (card && !card.querySelector('.event-info')) card = card.parentElement;
      if (!card) continue;
      const info = [...card.querySelectorAll('.event-info p')].map(text), label = text(card.querySelector('.event-card-text__label'));
      const until = info.find((x) => /^until /i.test(x)), title = text(t);
      if (!/exhibition/i.test(label) || !info.some((x) => /tate modern/i.test(x)) || !until || seen.has(title)) continue;
      seen.add(title); out.push({ title, until: until.replace(/^until /i, '') });
    }
    return { shows: out };
  },
  globe(html) {
    const d = new DOMParser().parseFromString(html, 'text/html'), out = [], seen = new Set(), today = Math.floor(Date.now() / 864e5);
    for (const c of d.querySelectorAll('.c-event-card')) {
      const title = text(c.querySelector('.c-event-card__title')), when = text(c.querySelector('.c-event-card__date')), venue = text(c.querySelector('.c-event-card__venue'));
      if (!title || seen.has(title) || /tour|workshop|course|cpd|revision|demonstration/i.test(title)) continue;
      const r = range(when, today);
      if (!r || r[0] > today || r[1] < today) continue;
      seen.add(title); out.push({ title, until: r[1], venue: /wanamaker/i.test(venue) ? 'Playhouse' : /globe/i.test(venue) ? 'Globe' : '' });
    }
    return { plays: out };
  },
};

function take(id, html) { try { WEB[id] = { ...PARSE[id](html), at: Date.now() }; } catch (_) { /* the page changed: keep what we had */ } }

if (Q.has('webtest')) {
  for (const id in SRC) fetch(`data/_web_${id}.html`).then((r) => (r.ok ? r.text() : null)).then((h) => h && take(id, h)).catch(() => {});
} else if (window.chrome && window.chrome.webview) {
  const byUrl = Object.fromEntries(Object.entries(SRC).map(([k, v]) => [v, k]));
  window.chrome.webview.addEventListener('message', (m) => {
    try { const o = JSON.parse(m.data); if (o && o.type === 'fetch' && o.ok && byUrl[o.url]) take(byUrl[o.url], o.text); } catch (_) {}
  });
  const ask = () => { for (const u of Object.values(SRC)) window.chrome.webview.postMessage('mocha:fetch:' + u); };
  ask(); setInterval(ask, 30 * 6e4);
}
export { range };
