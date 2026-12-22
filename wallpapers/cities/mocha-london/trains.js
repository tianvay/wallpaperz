// trains.js: which train stands, arrives or leaves at King's Cross and St Pancras right now, from the timetable in
// data/trains.json (tools/osm/trains.py). No drawing here: city.js puts the cars on the rails, hud.js prints the board.
//
// The timetable lists arrivals and departures, not which train becomes which. At a terminus a train leaves from the
// platform it came in on, so an arrival is joined with the next departure of the same company there. Where nothing fits,
// the train runs empty to or from the depot a few minutes before or after; those runs are marked `empty`, they are an
// assumption, not a published train. Eurostar publishes no platforms: they are given out in turn and marked `guess`.
// Everything is counted in London local minutes, taken from the system clock by the caller.

const KIN = { 'Great Northern': 'gtr', Thameslink: 'gtr' };   // one company, one fleet
const kin = (op) => KIN[op] || op;
const MINT = 1440, LONG = 150;   // a train is not left standing longer than this: it goes to the depot in between
// how trains move near the platform: braking to the buffers and pulling away at `acc`, `V` m/s through the throat
const ACC = 0.28, V = 9, TB = V / ACC;
export const RUN = 210;          // seconds before arrival / after departure during which a train is on the modelled track
export const travel = (sec) => (sec <= 0 ? 0 : sec < TB ? 0.5 * ACC * sec * sec : 0.5 * ACC * TB * TB + V * (sec - TB));

// ---- Eurostar live: delays, cancellations and platforms (GTFS-Realtime, Licence Ouverte 2.0, open to any page). A small
// reader for the protobuf wire format: only the few fields needed. LIVE.rev changes when something changed.
export const LIVE = { by: new Map(), rev: 0, at: 0 };
const FEED = 'https://integration-storage.dm.eurostar.com/gtfs-prod/gtfs_rt_v2.bin';
function fields(b) {
  const out = []; let i = 0;
  const vi = () => { let v = 0n, s = 0n; for (;;) { const c = b[i++]; v |= BigInt(c & 127) << s; s += 7n; if (c < 128 || i > b.length) return Number(BigInt.asIntN(64, v)); } };
  while (i < b.length) {
    const k = vi(), w = k & 7; let v;
    if (w === 0) v = vi(); else if (w === 2) { const n = vi(); v = b.subarray(i, i + n); i += n; } else if (w === 5) { v = null; i += 4; } else if (w === 1) { v = null; i += 8; } else throw new Error('wire type ' + w);
    out.push([k >> 3, v]);
  }
  return out;
}
const one = (m, f, d = null) => { const x = m.find((q) => q[0] === f); return x ? x[1] : d; };
const str = (b) => new TextDecoder().decode(b);
export function readFeed(buf, trips) {   // trips: the ids calling at St Pancras
  const by = new Map();
  for (const [f, ent] of fields(new Uint8Array(buf))) {
    if (f !== 2) continue;
    const tu = one(fields(ent), 3); if (!tu) continue;
    const u = fields(tu), t = fields(one(u, 1)), id = str(one(t, 1, new Uint8Array()));
    if (!trips.has(id)) continue;
    const r = { cancelled: one(t, 4, 0) === 3, delay: 0, plat: null };
    // St Pancras is always the first or the last call: departures take the first update, arrivals the last
    const calls = u.filter((q) => q[0] === 2).map((q) => fields(q[1])).sort((a, b) => one(a, 1, 0) - one(b, 1, 0)), dep = trips.get(id);
    const c = calls.length ? (dep ? calls[0] : calls[calls.length - 1]) : null;
    if (c && (!dep || one(c, 1, 0) <= 1)) {
      const x = one(c, dep ? 3 : 2) || one(c, dep ? 2 : 3); if (x) r.delay = one(fields(x), 1, 0) || 0;
      const q = one(c, 6), s = q && one(fields(q), 1), m = s && str(s).match(/^st_pancras.*_(\d+)$/); if (m) r.plat = +m[1];
      if (one(c, 5, 0) === 1) r.cancelled = true;
    }
    by.set(id, r);
  }
  return by;
}
export function startLive(D) {
  const trips = new Map(D.s.filter((r) => r[8]).map((r) => [r[8], r[1] === 1]));
  const ask = async () => {
    try {
      const r = await fetch(FEED, { signal: AbortSignal.timeout(30000), cache: 'no-cache' }); if (!r.ok) return;
      const by = readFeed(await r.arrayBuffer(), trips); LIVE.at = Date.now();
      const sig = (m) => JSON.stringify([...m]); if (sig(by) !== sig(LIVE.by)) { LIVE.by = by; LIVE.rev++; }
    } catch (_) { if (LIVE.by.size && Date.now() - LIVE.at > 30 * 6e4) { LIVE.by = new Map(); LIVE.rev++; } }   // too old: back to the timetable
  };
  ask(); setInterval(ask, 5 * 6e4);
}

export function makeTimetable(D) {
  const day0 = Date.UTC(+D.first.slice(0, 4), +D.first.slice(4, 6) - 1, +D.first.slice(6)) / 864e5;
  // the column of the run patterns for a day. Outside the published weeks the last published week stands in by weekday.
  function column(day) {
    const i = day - day0;
    const d = new Date(day * 864e5);
    if (d.getUTCMonth() === 11 && d.getUTCDate() === 25) return { i: -1, est: false };   // no trains on Christmas Day (the one Eurostar still filed is cancelled)
    if (i >= 0 && i < D.days) return { i, est: false };
    const base = D.days - 7; return { i: base + ((((i - base) % 7) + 7) % 7), est: true };
  }
  function events(day, shift) {
    const { i, est } = column(day), out = [];
    if (i < 0) return out;
    for (const [st, k, m, plat, half, op, place, run, trip] of D.s) {
      if (D.runs[run][i] !== '1') continue;
      const L = trip && !est ? LIVE.by.get(trip) : null, late = L ? Math.round(L.delay / 60) : 0;   // Eurostar's live feed
      if (L && L.cancelled) continue;
      out.push({ st, dep: k === 1, m: m + shift + late, late, live: !!L, plat: L && L.plat ? L.plat : plat, half, op: D.ops[op], place: D.places[place], est });
    }
    return out;
  }

  // one platform's day: joins arrivals and departures into stays { in, out, a, d } (a, d: the scheduled train or null)
  function pair(list, st, plat) {
    const stays = []; let here = [], freed = -1e9;
    const leave = (s, t) => { s.out = Math.max(s.in + 1, t); here = here.filter((x) => x !== s); freed = Math.max(freed, s.out); };
    list.sort((a, b) => a.m - b.m || (b.dep - a.dep));
    for (const e of list) {
      for (const s of [...here]) if (e.m - s.in > LONG) leave(s, s.in + 14);
      const two = e.half || here.some((s) => s.half);
      if (e.dep) {
        let s = [...here].reverse().find((x) => kin(x.op) === kin(e.op) && e.m > x.in);
        if (s && s.slot === 0) for (const o of [...here]) if (o.slot > 0) leave(o, Math.min(e.m - 2, o.in + 12));
        if (!s) {
          // nothing suitable here: an empty train comes in for it, after whoever blocks the platform has gone
          if (here.length >= (two ? 2 : 1)) for (const o of [...here]) leave(o, Math.min(e.m - 8, o.in + 12));
          const t = Math.min(e.m - 3, Math.max(e.m - 18, freed + 3));
          s = { st, plat, slot: here.length ? 1 : 0, half: e.half, op: e.op, in: t, a: null }; here.push(s); stays.push(s);
        }
        s.d = e; s.op = e.op; leave(s, e.m);
      } else {
        if (here.length >= (two ? 2 : 1)) for (const o of [...here].slice(two ? 1 : 0)) leave(o, Math.min(e.m - 3, o.in + 12));
        const s = { st, plat, slot: here.some((x) => x.slot === 0) ? 1 : 0, half: e.half, op: e.op, in: e.m, a: e, d: null };
        here.push(s); stays.push(s);
      }
    }
    for (const s of [...here]) leave(s, s.in + 14);
    for (const s of stays) if (!s.d) s.d = null;
    return stays;
  }

  // Eurostar: hand the trains round platforms 5–10; a train turns in 45 minutes at the least
  function eurostar(list) {
    list.sort((a, b) => a.m - b.m || (b.dep - a.dep));
    const stays = [], free = [5, 6, 7, 8, 9, 10].map((plat) => ({ plat, at: -1e9 })), here = [];
    const take = (t, want) => {
      if (want) { const w = free.find((x) => x.plat === want); if (w) { const i = here.findIndex((s) => s.f === w); if (i >= 0) { const s = here.splice(i, 1)[0]; s.out = Math.max(s.in + 1, Math.min(s.in + 40, t - 5)); w.at = s.out; } if (w.at <= t - 1) { w.at = 1e9; return w; } } } 
      let f = free.filter((x) => x.at <= t - 4).sort((a, b) => a.at - b.at)[0];
      if (!f) { const s = here.sort((a, b) => a.in - b.in).shift(); s.out = Math.max(s.in + 1, Math.min(s.in + 40, t - 5)); f = s.f; }   // all six taken: the longest there goes to the depot
      f.at = 1e9; return f;
    };
    for (const e of list) {
      for (let i = here.length - 1; i >= 0; i--) if (e.m - here[i].in > 240) { const s = here[i]; s.out = s.in + 40; s.f.at = s.out; here.splice(i, 1); }
      if (!e.dep) { const f = take(e.m, e.plat); const s = { st: 2, plat: f.plat, slot: 0, half: '', op: e.op, in: e.m, a: e, d: null, f, guess: f.plat !== e.plat }; here.push(s); stays.push(s); continue; }
      const i = here.findIndex((s) => e.m - s.in >= 45 && (!e.plat || e.plat === s.plat));
      let s;
      if (i >= 0) s = here.splice(i, 1)[0];
      else { const f = take(e.m - 40, e.plat); s = { st: 2, plat: f.plat, slot: 0, half: '', op: e.op, in: e.m - 40, a: null, f, guess: f.plat !== e.plat }; stays.push(s); }
      s.d = e; s.out = e.m; s.f.at = e.m;
    }
    for (const s of here) { s.out = s.in + 40; }
    return stays;
  }

  let key = null, stays = [], deps = [], arrs = [], est = false;
  let rev = -1;
  function build(day) {
    if (key === day && rev === LIVE.rev) return; key = day; rev = LIVE.rev;
    const all = [...events(day - 1, -MINT), ...events(day, 0), ...events(day + 1, MINT)];
    est = column(day).est;
    const by = new Map(); stays = [];
    for (const e of all) { if (e.st === 2 || e.plat === null) continue; const k = e.st + ':' + e.plat; (by.get(k) || by.set(k, []).get(k)).push(e); }
    for (const [k, l] of by) { const [st, p] = k.split(':').map(Number); stays.push(...pair(l, st, p)); }
    stays.push(...eurostar(all.filter((e) => e.st === 2)));
    stays.forEach((s, i) => { s.id = day + ':' + i; });
    for (const s of stays) for (const e of [s.a, s.d]) if (e && e.plat === null) { e.plat = s.plat; e.guess = true; }
    deps = all.filter((e) => e.dep).sort((a, b) => a.m - b.m); arrs = all.filter((e) => !e.dep).sort((a, b) => a.m - b.m);
  }

  return {
    // lms: London local time in ms (UTC ms + offset). dist: metres still to go to the stop, or gone since leaving it
    now(lms) {
      const day = Math.floor(lms / 864e5), min = (lms - day * 864e5) / 6e4; build(day);
      const out = [];
      for (const s of stays) {
        const toIn = (s.in - min) * 60, sinceOut = (min - s.out) * 60;
        if (toIn > RUN || sinceOut > RUN) continue;
        const phase = toIn > 0 ? 'in' : sinceOut > 0 ? 'out' : 'stand';
        out.push({ s, phase, dist: toIn > 0 ? travel(toIn) : travel(sinceOut), empty: phase === 'in' ? !s.a : phase === 'out' ? !s.d : false });
      }
      return out;
    },
    // the next n departures (or arrivals) at the stations in sts
    board(lms, sts, n, arrivals = false) {
      const day = Math.floor(lms / 864e5), min = (lms - day * 864e5) / 6e4; build(day);
      const out = []; for (const e of arrivals ? arrs : deps) { if (e.m < min || !sts.includes(e.st)) continue; out.push(e); if (out.length >= n) break; }
      return out;
    },
    count(lms, sts) { const day = Math.floor(lms / 864e5); build(day); const f = (l) => l.filter((e) => e.m >= 0 && e.m < MINT && sts.includes(e.st)).length; return { dep: f(deps), arr: f(arrs) }; },
    isEstimate(lms) { build(Math.floor(lms / 864e5)); return est; },
    lastDay: (day0 + D.days - 1) * 864e5,
    _stays(day) { build(day); return stays; },
  };
}
