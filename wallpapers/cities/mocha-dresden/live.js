// live.js: what Mocha Dresden reads from the outside world while it runs.
// - The Elbe at the Dresden gauge (PEGELONLINE, Wasserstraßen- und Schifffahrtsverwaltung des Bundes; open to any
//   page): the water level every 15 minutes and the discharge. city.js lets the river rise and fall with it.
// - The Semperoper's programme (semperoper.de): the page may not be read by the wallpaper itself (no CORS), so the app
//   downloads it ("mocha:fetch:<url>", source/WebFetch.cs) and hands it over; WEB.semper then lists today's shows.
// ?webtest loads a saved copy from data/_web_semper.html instead (for tests in the browser).
import { Q } from './base.js';

// ---------------------------------------------------------------------------------------------- the Elbe gauge
export const PEGEL = { cm: null, at: 0, q: null, trend: 0, pts: [], src: '', busy: false };
const GAUGE = 'https://www.pegelonline.wsv.de/webservices/rest-api/v2/stations/DRESDEN';
async function loadPegel() {
  if (PEGEL.busy) return; PEGEL.busy = true;
  try {
    const w = await fetch(`${GAUGE}/W/measurements.json?start=P1D`, { signal: AbortSignal.timeout(20000) }).then((r) => r.json());
    PEGEL.pts = w.map((m) => [Date.parse(m.timestamp), m.value]).filter((p) => isFinite(p[1]));
    const last = PEGEL.pts[PEGEL.pts.length - 1], before = PEGEL.pts.find((p) => p[0] >= last[0] - 3 * 36e5) || PEGEL.pts[0];
    PEGEL.cm = last[1]; PEGEL.at = last[0]; PEGEL.trend = last[1] - before[1];
    try { const q = await fetch(`${GAUGE}/Q/currentmeasurement.json`, { signal: AbortSignal.timeout(20000) }).then((r) => r.json()); PEGEL.q = q.value; } catch (_) {}
    PEGEL.src = 'PEGELONLINE';
  } catch (e) { PEGEL.src = 'keine Verbindung'; }
  PEGEL.busy = false;
}
if (Q.has('pegel')) Object.assign(PEGEL, { cm: +Q.get('pegel'), at: Date.now(), trend: 0, src: 'Test' });
else { loadPegel(); setInterval(loadPegel, 15 * 6e4); }

// ---------------------------------------------------------------------------------------------- the Semperoper
export const WEB = { semper: null };
const SRC = { semper: 'https://www.semperoper.de/spielplan.html' };
const PARSE = {
  // every show: .ni-schedule-event with its title, category (Oper, Ballett, Konzert ...), start and stage
  semper(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html'), shows = [];
    for (const ev of doc.querySelectorAll('.ni-schedule-event')) {
      const title = ev.querySelector('.ni-bannertitle'), time = ev.querySelector('time[datetime]');
      if (!title || !time) continue;
      const venue = (ev.querySelector('.ni-event-venue') || {}).textContent || '';
      shows.push({ title: title.textContent.trim(), cat: ((ev.querySelector('.ni-event-category') || {}).textContent || '').trim(),
        at: time.getAttribute('datetime'), venue: venue.replace(/\s+/g, ' ').trim() });
    }
    return { shows };
  },
};
function take(id, html) { try { WEB[id] = { ...PARSE[id](html), at: Date.now() }; } catch (e) { /* keep the last good one */ } }
if (Q.has('webtest')) {
  for (const id in SRC) fetch(`data/_web_${id}.html`).then((r) => (r.ok ? r.text() : null)).then((t) => t && take(id, t));
} else if (window.chrome && window.chrome.webview) {
  window.chrome.webview.addEventListener('message', (m) => {
    try { const o = JSON.parse(m.data); if (o && o.type === 'fetch' && o.ok) for (const id in SRC) if (o.url === SRC[id]) take(id, o.text); } catch (_) {}
  });
  const ask = () => { for (const id in SRC) window.chrome.webview.postMessage('mocha:fetch:' + SRC[id]); };
  ask(); setInterval(ask, 30 * 6e4);
}
// today's shows in Dresden time ('YYYY-MM-DD'), from the list
export function showsOn(day) { return WEB.semper ? WEB.semper.shows.filter((s) => s.at.slice(0, 10) === day) : null; }
