// sections.js: what the HUD explains, one part after another. explode: the parts float apart while it is shown;
// layers: which parts glow; anchor: where the label points (Westminster frame, before the part's lift; 'dial' and
// 'ins' mean the dial or inscription facing the camera); cam: distance and height of the camera's circle.
// Facts: parliament.uk (Big Ben facts and figures, Great Clock, Great Bell, conservation 2017–2022), Wikipedia.
import { DIAL_Y, BELL_Y } from './tower.js';
import { PLACES, STATS, ZONE, ZONE_HA, BISHOPSGATE, ABBEY, TB, LEADENHALL, SIGHTS, KXS, SPS } from './city.js';

const ALL = [
  { id: 'turm', name: 'ELIZABETH TOWER', short: 'TURM', anchor: [6, 38, 6], cam: { r: 175, y: 50 }, dur: 16,   // longer: the flight home from Tower Bridge comes first
    text: 'Der Uhrturm am Nordende des Parlaments, 1843–1859 von Charles Barry und Augustus Pugin erbaut. Seit 2012 heißt er Elizabeth Tower – Big Ben ist eigentlich nur die große Glocke.',
    data: [['HÖHE', '96 m · 11 Etagen'], ['GRUNDFLÄCHE', '12 × 12 m'], ['STUFEN', '334 · 399 bis zum Licht'], ['NEIGUNG', '≈ 23 cm nach Nordwesten']] },
  { id: 'uhrwerk', name: 'DAS UHRWERK', short: 'UHRWERK', anchor: [-1.6, 54.5, 0], layers: ['uhrwerk'], explode: true, cam: { r: 34, y: 60 },
    text: 'Entworfen von Edmund Beckett Denison, gebaut von Dent, seit dem 31. Mai 1859 in Gang. Drei Räderwerke: Gehwerk, Viertelschlag und Stundenschlag.',
    data: [['GEWICHT', '≈ 5 t Gusseisen'], ['GENAUIGKEIT', 'Stundenschlag ± 1 s']] },
  { id: 'pendel', name: 'PENDEL UND HEMMUNG', short: 'PENDEL', anchor: [0, 49.6, 1.25], layers: ['uhrwerk'], explode: true, cam: { r: 30, y: 57 },
    text: 'Das Pendel ist 4,4 m lang und 310 kg schwer, ein Schlag alle zwei Sekunden. Feinregulierung mit alten Pennys: jeder lässt die Uhr am Tag 0,4 s schneller gehen.',
    data: [['SCHLAG', '2 s'], ['HEMMUNG', 'doppelte Schwerkraft-']] },
  { id: 'treppe', name: 'IM SCHAFT', short: 'TREPPE', anchor: [0, 26, 0], layers: ['schaft'], explode: true, cam: { a: -Math.PI / 4, arc: 0.3, r: 72, h: 44, y: 26 },
    text: 'Innen ist der Turm fast hohl: 334 Kalksteinstufen winden sich an den Wänden hinauf bis zur Glockenstube. In der Mitte läuft der offene Schacht, in dem die drei Gewichte des Uhrwerks hängen.',
    data: [['STUFEN', '334 bis zu den Glocken'], ['WÄNDE', 'Ziegel, außen Anston-Kalkstein'], ['SEIT 2022', 'mit Aufzug']] },
  { id: 'ziffer', name: 'ZIFFERBLÄTTER', short: 'ZIFFERBLATT', anchor: 'dial', layers: ['ziffer'], cam: { r: 52, y: DIAL_Y },
    text: 'Vier Zifferblätter, je 7 m groß, aus 324 Stück Opalglas, nachts von hinten beleuchtet. Seit der Restaurierung wieder in Preußischblau und Gold.',
    data: [['MINUTENZEIGER', '4,2 m · Kupfer'], ['STUNDENZEIGER', '2,7 m · Rotguss']] },
  { id: 'inschrift', name: 'INSCHRIFT', short: 'INSCHRIFT', anchor: 'ins', layers: ['ziffer'], cam: { r: 42, y: DIAL_Y - 4 },
    text: 'Unter jedem Zifferblatt steht in Gold: DOMINE SALVAM FAC REGINAM NOSTRAM VICTORIAM PRIMAM – „Herr, beschütze unsere Königin Victoria die Erste“.',
    data: [['SPRACHE', 'Latein'], ['BUCHSTABEN', 'Gold auf Blau']] },
  { id: 'glocke', name: 'BIG BEN', short: 'BIG BEN', anchor: [0, BELL_Y + 2.6, 0], layers: ['glocken'], explode: true, cam: { r: 46, y: BELL_Y + 31 },
    text: 'Die große Stundenglocke: 13,7 t, 2,2 m hoch, 2,7 m breit, Ton E. Kurz nach dem ersten Läuten 1859 bekam sie einen Riss; seither schlägt ein leichterer Hammer.',
    data: [['GEWICHT', '13,7 t'], ['HAMMER', '200 kg']] },
  { id: 'viertel', name: 'VIERTELSTUNDEN-GLOCKEN', short: 'VIERTELGLOCKEN', anchor: [3.3, 73, 3.3], layers: ['glocken'], explode: true, cam: { r: 40, y: BELL_Y + 32 },
    text: 'Vier Glocken in Gis, Fis, E und H spielen die Westminster-Melodie aus Cambridge. Zur vollen Stunde endet sie kurz vor dem ersten Schlag der großen Glocke.',
    data: [['GEWICHT', '1,1 · 1,3 · 1,7 · 4 t'], ['MELODIE', '5 Wechsel à 4 Töne']] },
  { id: 'ayrton', name: 'AYRTON-LICHT', short: 'AYRTON-LICHT', anchor: [0, 89.6, 2], layers: ['ayrton'], cam: { r: 68, y: 86 }, live: 'ayrton',
    text: 'Die Laterne über der Glockenstube brennt, wenn das Parlament nach Einbruch der Dunkelheit tagt – seit 1873, benannt nach dem Minister Acton Smee Ayrton.',
    data: [] },
  { id: 'dach', name: 'DACH UND SPITZE', short: 'DACH', anchor: [3.5, 82, 3.5], layers: ['dach', 'spitze'], cam: { r: 125, y: 84 },
    text: 'Gusseiserne Dachplatten mit vergoldeten Ornamenten, darüber die eiserne Spitze. Bei der Restaurierung 2017–2022 wurden 3.343 Dachteile aufgearbeitet oder neu gegossen.',
    data: [['RESTAURIERUNG', '≈ 80 Mio. £'], ['SPITZE', '96 m']] },
  { id: 'westminster', name: 'WESTMINSTER', short: 'WESTMINSTER', zone: ZONE, dur: 20,
    anchor: ZONE ? [ZONE.reduce((a, p) => a + p[0], 0) / ZONE.length, 0, ZONE.reduce((a, p) => a + p[1], 0) / ZONE.length] : [0, 97, 0],
    cam: { c: [-90, 170], a: 0.55, arc: 0.3, r: 560, h: 330, y: 0 },
    facts: { title: 'WESTMINSTER', sub: "UNESCO-WELTERBE // PALAST · ABBEY · ST MARGARET'S", at: ZONE ? [ZONE.reduce((a, p) => a + p[0], 0) / ZONE.length, ZONE.reduce((a, p) => a + p[1], 0) / ZONE.length] : [0, 0], where: 'CITY OF WESTMINSTER', strip: 'day',
      rows: [['WELTERBE', 'seit 1987 · Nr. 426'], ['FLÄCHE', `${ZONE_HA.toLocaleString('de-DE', { maximumFractionDigits: 1 })} ha`], ['WESTMINSTER ABBEY', 'Neubau ab 1245 · Krönungen seit 1066'], ["ST MARGARET'S", 'Kirche des Parlaments · 1523'], ['MODELL', `OpenStreetMap · ${STATS.buildings.toLocaleString('de-DE')} Gebäude`]] },
    text: `Seit 1987 Welterbe der UNESCO: der Palast, Westminster Abbey und St Margaret's Church (markiert). Ringsum ist das ganze Viertel aus OpenStreetMap gebaut – jedes Haus mit Höhe und Dachform, jede Straße, jeder Baum.`,
    data: [['WELTERBE', `seit 1987 · ${ZONE_HA.toLocaleString('de-DE', { maximumFractionDigits: 1 })} ha`], ['GEBÄUDE', `${STATS.buildings.toLocaleString('de-DE')} aus der Karte`], ['BÄUME · STRASSEN', `${STATS.trees.toLocaleString('de-DE')} · ${STATS.roadKm} km mit Verkehr`]] },
  { id: 'parlament', name: 'PALACE OF WESTMINSTER', short: 'PARLAMENT', anchor: [PLACES.central.x, 92, PLACES.central.z], dur: 18,
    cam: { c: [-20, 140], a: 0, arc: 0.45, r: 240, h: 30, y: 30 }, live: 'parlament',
    facts: { title: 'PALACE OF WESTMINSTER', sub: 'HOUSES OF PARLIAMENT // NEUGOTIK', at: [PLACES.central.x, PLACES.central.z], where: 'AN DER THEMSE', strip: 'day',
      rows: [['BAUZEIT', '1840 – 1870'], ['ARCHITEKTEN', 'Charles Barry · A. W. N. Pugin'], ['FLUSSFRONT', '≈ 266 m'], ['INNEN', '1.100 Räume · 100 Treppen · 4,8 km Gänge'], ['ÄLTESTER TEIL', 'Westminster Hall, 1097']] },
    text: 'Nach dem Brand von 1834 von Charles Barry und A. W. N. Pugin im Perpendicular-Stil neu gebaut. Über 1.100 Räume, 100 Treppen und 4,8 km Gänge; über der Central Lobby der achteckige Mittelturm, 91 m.',
    data: [] },
  { id: 'victoria', name: 'VICTORIA TOWER', short: 'VICTORIA TOWER', anchor: [PLACES.victoria.x, 100, PLACES.victoria.z], dur: 16,
    cam: { c: [PLACES.victoria.x, PLACES.victoria.z], a: 0.35, arc: 0.35, r: 175, h: 55, y: 62 },
    facts: { title: 'VICTORIA TOWER', sub: 'SÜDTURM DES PALASTS // ARCHIV', at: [PLACES.victoria.x, PLACES.victoria.z], where: 'PALACE OF WESTMINSTER', strip: 'day',
      rows: [['BAUZEIT', '1843 – 1860'], ['HÖHE', '98,5 m · Fahnenmast 22,3 m'], ['GRUNDSTEIN', '22. Dezember 1843'], ['EINGANG', "Sovereign's Entrance · 15 m hoch"], ['ARCHIV', 'Parlamentsakten seit 1497']] },
    text: 'Der höchste Turm des Palasts: 98,5 m bis zum Fuß des Fahnenmasts. Durch den Sovereign\'s Entrance an seinem Fuß fährt der König zur State Opening; innen lagern die Parlamentsarchive.',
    data: [['FAHNE', 'Union Flag · täglich seit 2010']] },
  { id: 'bruecke', name: 'WESTMINSTER BRIDGE', short: 'BRÜCKE', anchor: [PLACES.bridge.x, 8, PLACES.bridge.z], dur: 18,
    cam: { c: [PLACES.bridge.x, PLACES.bridge.z], a: Math.PI / 2, arc: 0.3, r: 230, h: 26, y: 3 }, live: 'bridge',
    facts: { title: 'WESTMINSTER BRIDGE', sub: 'GUSSEISEN // THOMAS PAGE · CHARLES BARRY', at: [PLACES.bridge.x, PLACES.bridge.z], where: 'ÜBER DIE THEMSE', strip: 'tide',
      rows: [['ERÖFFNET', '24. Mai 1862'], ['MASSE', '≈ 250 m lang · 26 m breit'], ['BÖGEN', '7 elliptische Bögen'], ['FARBE', 'Grün wie die Bänke des Unterhauses'], ['STRASSE', 'A302 · Busse, Taxis, Fußgänger']] },
    text: 'Thomas Pages Gusseisenbrücke von 1862, gotische Details von Charles Barry: sieben elliptische Bögen auf Granitpfeilern, grün gestrichen wie die Bänke des Unterhauses. Die Themse steigt und fällt hier mit der Tide.',
    data: [] },
  ...(PLACES.bishopsgate ? bishopsgate() : []),
  ...(PLACES.abbey ? [{ id: 'abbey', name: 'WESTMINSTER ABBEY', short: 'ABBEY', anchor: [ABBEY.at[0], 52, ABBEY.at[1]], dur: 18,
    cam: { c: ABBEY.at, a: ABBEY.view, arc: 0.35, r: 215, h: 78, y: 30 },
    facts: { title: 'WESTMINSTER ABBEY', sub: 'KRÖNUNGSKIRCHE // GOTIK AB 1245', at: ABBEY.at, where: 'CITY OF WESTMINSTER', strip: 'hours',
      hours: { label: 'BESICHTIGUNG', days: [null, [9.5, 15.5], [9.5, 15.5], [9.5, 15.5], [9.5, 15.5], [9.5, 15.5], [9.5, 15]], src: 'westminster-abbey.org · kurzfristig änderbar' },
      rows: [['NEUBAU', 'ab 1245 · Heinrich III.'], ['WESTTÜRME', '68,7 m · Hawksmoor, 1745'], ['GEWÖLBE', '≈ 31 m · Englands höchstes gotisches'], ['KRÖNUNGEN', '40 seit 1066 · zuletzt 2023'], ['GRÄBER', 'über 3.300 Menschen · 18 Monarchen']] },
    text: 'Krönungskirche seit 1066. Heinrich III. ließ sie ab 1245 neu bauen, das Langhaus war erst 1517 fertig, die Westtürme setzte Nicholas Hawksmoor 1745 auf. Strebebögen tragen das höchste gotische Gewölbe Englands; im Südosten das achteckige Kapitelhaus.',
    data: [['BESUCHER', '1,72 Mio. im Jahr 2024'], ['SONNTAG', 'nur zu den Gottesdiensten'], ['GALERIEN', 'im Triforium · 16 m über dem Boden']] }] : []),
  ...(PLACES.leadenhall ? [{ id: 'leadenhall', name: 'THE LEADENHALL BUILDING', short: 'CHEESEGRATER', anchor: [LEADENHALL.at[0], 160, LEADENHALL.at[1]], dur: 16,
    cam: { c: LEADENHALL.at, a: Math.PI / 2 + 0.3, arc: 0.25, r: 400, h: 250, y: 110 },
    facts: { title: 'LEADENHALL BUILDING', sub: '„THE CHEESEGRATER“ // ROGERS STIRK HARBOUR + PARTNERS', at: LEADENHALL.at, where: 'CITY OF LONDON', strip: 'day',
      rows: [['FERTIG', '2014'], ['HÖHE', '224,5 m · 48 Etagen'], ['NEIGUNG', "10,62° · für den Blick auf St Paul's"], ['TRAGWERK', 'Stahl-Megaframe · Arup'], ['VERKAUFT', '2017 an CC Land · 1,15 Mrd. £']] },
    text: "Die Südseite kippt um 10,62° nach hinten, damit der Turm von der Fleet Street aus nicht hinter der Kuppel von St Paul's steht. Ein Stahl-Megaframe trägt ihn, seine Diagonalen treffen sich alle sieben Etagen; Aufzüge und Technik sitzen im gelben Kern auf der Nordseite.",
    data: [['SPITZNAME', 'vom Stadtplaner Peter Rees'], ['UNTEN', 'sieben Etagen hoher offener Platz'], ['NACHBAR', '22 Bishopsgate · ≈ 90 m']] }] : []),
  ...(PLACES.towerbridge ? [{ id: 'towerbridge', name: 'TOWER BRIDGE', short: 'TOWER BRIDGE', anchor: [TB.at[0], 62, TB.at[1]], dur: 18,
    cam: { c: TB.at, a: TB.view + 0.75, arc: 0.22, r: 215, h: 46, y: 36 }, live: 'towerbridge', prism: TB.box && { ...TB.box, col: 'blue', edge: true },
    facts: { title: 'TOWER BRIDGE', sub: 'KLAPP- UND HÄNGEBRÜCKE // JONES · WOLFE BARRY', at: TB.at, where: 'ÜBER DIE THEMSE', strip: 'hours',
      hours: { label: 'AUSSTELLUNG · GLASBODEN', days: [[9.5, 18], [9.5, 18], [9.5, 18], [9.5, 18], [9.5, 18], [9.5, 18], [9.5, 18]], closed: ['12-24', '12-25', '12-26'], src: 'towerbridge.org.uk' },
      rows: [['ERÖFFNET', '30. Juni 1894'], ['TÜRME', '65 m · dazwischen 61 m'], ['STEGE', '≈ 42 m über Hochwasser'], ['KLAPPEN', 'je ≈ 1.070 t · in ≈ 5 min oben'], ['ÖFFNUNGEN', 'über 500 im Jahr']] },
    text: 'Horace Jones und John Wolfe Barry bauten sie 1886–1894: zwei gotische Türme auf Pfeilern im Fluss, oben verbunden durch die Fußgängerstege, seit 2014 mit Glasboden. Für Schiffe über 9 m heben sich die beiden Klappen – angemeldet mindestens 24 Stunden vorher.',
    data: [['SEITEN', 'Hängebrücken · je 82 m'], ['ANTRIEB', 'Hydraulik · bis 1976 mit Dampf'], ['FARBE', 'Blau-Weiß · 1977 rot-weiß-blau']] }] : []),
  { id: 'themse', name: 'DIE THEMSE', short: 'THEMSE', anchor: [PLACES.bridge.x, 3, PLACES.bridge.z - 260], dur: 18,
    cam: { c: [PLACES.bridge.x, PLACES.bridge.z - 120], a: -Math.PI / 2 - 0.45, arc: 0.25, r: 300, h: 2000, y: 0 }, live: 'themse',   // high above: the city plan round the river
    facts: { title: 'DIE THEMSE', sub: 'TIDENFLUSS // VON DEN COTSWOLDS ZUR NORDSEE', at: [PLACES.bridge.x, PLACES.bridge.z - 260], where: 'WESTMINSTER REACH', strip: 'tide',
      rows: [['LÄNGE', '≈ 346 km'], ['GEZEITEN', 'bis Teddington Lock · 88 km landeinwärts'], ['TIDENHUB', 'an der London Bridge bis ≈ 7 m'], ['THAMES BARRIER', 'seit 1982 · schützt vor Sturmfluten'], ['UFERMAUERN', 'Bazalgette, 1860er Jahre']] },
    text: 'Zweimal am Tag kommt die Flut aus der Nordsee die Themse herauf: In Westminster steigt und fällt das Wasser um mehrere Meter, im Modell live nach dem Pegel. Die Uferstraßen sind Joseph Bazalgettes Kanalisation nach dem „Großen Gestank“ von 1858; unter dem Fluss läuft seit 2025 der Thames Tideway Tunnel.',
    data: [] },
  { id: 'eye', name: 'LONDON EYE', short: 'LONDON EYE', anchor: [PLACES.eye.x, 135, PLACES.eye.z], dur: 18,
    cam: { c: [PLACES.eye.x, PLACES.eye.z], a: Math.PI, arc: 0.35, r: 300, h: 75, y: 64 }, live: 'eye',
    facts: { title: 'LONDON EYE', sub: 'RIESENRAD // MARKS BARFIELD', at: [PLACES.eye.x, PLACES.eye.z], where: 'SOUTH BANK', strip: 'eye',
      rows: [['ERÖFFNET', '2000'], ['HÖHE', '135 m · Felge 120 m'], ['KABINEN', '32 · je 25 Personen · 10 t'], ['TEMPO', '26 cm/s · 30 min pro Runde'], ['LICHT', 'LED seit 2006']] },
    text: 'Das Riesenrad von Marks Barfield (2000): 135 m hoch, eine Felge von 120 m an 64 Seilspeichen, nur von einem A-Rahmen an Land gehalten. 32 Kabinen für je 25 Menschen, eine Runde in rund 30 Minuten.',
    data: [] },
  ...sights(),
];
// the tour: the tower closed, then once exploded (clockwork and bells), closed again; then out over Westminster and the City
const ORDER = ['turm', 'ziffer', 'inschrift', 'uhrwerk', 'pendel', 'treppe', 'glocke', 'viertel', 'ayrton', 'dach', 'westminster', 'abbey', 'victoria', 'parlament',
  'mi6', 'bruecke', 'themse', 'eye', 'trafalgar', 'natgallery', 'stmartin', 'fallow', 'kawan', 'kingsx', 'nine', 'barlow', 'stpancras', 'stpauls', 'tate', 'globe', 'shard', 'ramsay', 'h22', 'bsk', 'academy', 'luckycat', 'rgrhigh', 'terrace',
  'leadenhall', 'gherkin', 'walkie', 'tower', 'towerbridge'];
export const SECTIONS = ORDER.map((id) => ALL.find((x) => x.id === id)).filter(Boolean);

// 22 Bishopsgate's top floors, one section per venue (sources, read 20 Dec 2026: horizon22.co.uk, ianVisits, The Caterer,
// Time Out, Restaurant Online, Michelin Guide, OpenTable, gordonramsayacademy.com). The storey heights are estimates:
// level 58 at 254 m (Horizon 22), the roof at 278 m.
function bishopsgate() {
  const B = PLACES.bishopsgate, at = [B.x, B.z], out = BISHOPSGATE.outline, top = BISHOPSGATE.pts;
  const [c0, c1] = BISHOPSGATE.crown, st = (c1 - c0) / 4, fl = (k) => [c0 + k * st, c0 + (k + 1) * st];
  const LV = { 58: [254, c0], 59: fl(0), 60: fl(1), 61: fl(2) };   // level 58 (Horizon 22, 254 m) lies below the shoulder; above 61 the plant
  // the crown's long axis, measured from its south end (0) to its north end (1); a venue takes a slice of it
  const n = top.length, mx = top.reduce((a, p) => a + p[0], 0) / n, mz = top.reduce((a, p) => a + p[1], 0) / n;
  let sxx = 0, szz = 0, sxz = 0; for (const [x, z] of top) { sxx += (x - mx) ** 2; szz += (z - mz) ** 2; sxz += (x - mx) * (z - mz); }
  const phi = 0.5 * Math.atan2(2 * sxz, sxx - szz); let ax = [Math.cos(phi), Math.sin(phi)]; if (ax[1] > 0) ax = [-ax[0], -ax[1]];   // pointing north (-z)
  const us = top.map(([x, z]) => x * ax[0] + z * ax[1]), uMin = Math.min(...us), uMax = Math.max(...us);
  const clip = (P, k, sg) => { const o = []; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], fa = sg * (a[0] * ax[0] + a[1] * ax[1] - k), fb = sg * (b[0] * ax[0] + b[1] * ax[1] - k);
    if (fa >= 0) o.push(a); if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } } return o; };
  const slice = (f0, f1) => clip(clip(top, uMin + f0 * (uMax - uMin), 1), uMin + f1 * (uMax - uMin), -1);
  const mid = ([a, b]) => (a + b) / 2, look = Math.atan2(-B.z, -B.x);   // the camera stands on the Westminster side
  const cam = (y, r = 150, da = 0.25) => ({ c: at, a: look + da, arc: 0.22, r, h: y + 14, y });
  // for a venue at one end of the crown: the camera stands off that end, looking at it
  const camAt = (y, P, r = 95, da = 0.3) => { const c = cen(P); return { c, a: Math.atan2(c[1] - mz, c[0] - mx) + da, arc: 0.2, r, h: y + 12, y }; };
  const cen = (P) => [P.reduce((q, p) => q + p[0], 0) / P.length, P.reduce((q, p) => q + p[1], 0) / P.length];   // each label sits on its own venue
  const sec = (o) => { const c = cen(o.prism.pts); return { dur: 13, group: 'bishopsgate', ...o, anchor: [c[0], (o.lv[0] + o.lv[1]) / 2, c[1]], facts: { at, where: 'CITY OF LONDON', ...o.facts } }; };
  return [
    { id: 'ramsay', name: '22 BISHOPSGATE', short: '22 BISHOPSGATE', dur: 16, anchor: [B.x, 266, B.z], cam: { c: at, a: look + 0.25, arc: 0.22, r: 560, h: 210, y: 140 },
      prism: { pts: out, y0: 0, y1: 278, col: 'mauve' },   // the whole tower
      facts: { title: '22 BISHOPSGATE', sub: 'CITY OF LONDON // PLP ARCHITECTURE', at, where: 'CITY OF LONDON', strip: 'day',
        rows: [['FERTIG', '2020'], ['HÖHE', '278 m · 62 Etagen'], ['GORDON RAMSAY', 'Level 59 – 61 · fünf Lokale'], ['AUSSICHT', 'Horizon 22 · Eintritt frei'], ['AUFZÜGE', '8 m/s · 41 s bis Level 58']] },
      text: 'Das höchste Haus der City. In der gläsernen Krone hat Gordon Ramsay seit 2025 seine Lokale: Londons höchstes Restaurant, ein Sternerestaurant mit zwölf Plätzen und seit Mai 2026 sein hundertstes. Darunter die freie Aussichtsplattform Horizon 22.',
      data: [['LEVEL 61', 'Lucky Cat Terrace'], ['LEVEL 60', 'Lucky Cat · Ramsay High'], ['LEVEL 59', 'Bread Street Kitchen · Academy'], ['LEVEL 58', 'Horizon 22']] },
    sec({ id: 'h22', name: 'HORIZON 22', short: 'LEVEL 58', lv: LV[58], cam: cam(mid(LV[58]), 150, 0.1), prism: { pts: out, y0: LV[58][0], y1: LV[58][1], col: 'mauve' },
      facts: { title: 'HORIZON 22', sub: 'LEVEL 58 // AUSSICHT · KOCHSCHULE', strip: 'hours',
        hours: { label: 'HORIZON 22', days: [[10, 16], [10, 18], [10, 18], [10, 18], [10, 18], [10, 18], [10, 17]], closed: ['12-25', '12-26', '01-01'], src: 'horizon22.co.uk' },
        rows: [['ERÖFFNET', '27. September 2023'], ['HÖHE', '254 m · The Shard: 244 m'], ['BESUCHER', '280 zugleich · ≈ 45 min'], ['BLICK', '300° · Eintritt frei'], ['RAUMHÖHE', '8,4 m']] },
      text: 'Londons höchste Aussichtsplattform, 254 m über der Straße und frei zugänglich – das war Bedingung für die Baugenehmigung. Darüber, in der gläsernen Krone, beginnen Gordon Ramsays Etagen.',
      data: [['AUFZUG', '8 m/s · 41 s bis hier'], ['DARÜBER', 'Level 59 – 61 · Ramsays Lokale']] }),
    sec({ id: 'academy', name: 'GORDON RAMSAY ACADEMY', short: 'ACADEMY', lv: LV[59], cam: camAt(mid(LV[59]), slice(0.86, 1)), prism: { pts: slice(0.86, 1), y0: LV[59][0], y1: LV[59][1], col: 'red' },
      facts: { title: 'RAMSAY ACADEMY', sub: 'KOCHSCHULE // NEBEN BREAD STREET KITCHEN', strip: 'day',
        rows: [['KURSE', 'für 8–10 Gäste · ab 16 Jahren'], ['KLASSIKER', 'Beef Wellington · halber Tag 110 £'], ['LAUT TIME OUT', 'höchste Kochschule Europas'], ['EBENE', 'Nordende der Krone']] },
      text: 'Die Kochschule am Nordende der Krone, neben Bread Street Kitchen: Kurse für acht bis zehn Gäste, vom Beef Wellington bis zum Sushi. Time Out nennt die Etage 58M – die Grafik des Hauses setzt die Academy neben Bread Street Kitchen.',
      data: [['TEILNEHMER', '8–10 pro Kurs'], ['MINDESTALTER', '16 Jahre']] }),
    sec({ id: 'bsk', name: 'BREAD STREET KITCHEN', short: 'LEVEL 59', lv: LV[59], cam: cam(mid(LV[59]), 150, 0.35), prism: { pts: slice(0, 0.86), y0: LV[59][0], y1: LV[59][1], col: 'yellow' },
      facts: { title: 'BREAD STREET KITCHEN', sub: 'LEVEL 59 // BRITISCH-EUROPÄISCH', strip: 'day',
        rows: [['ERÖFFNET', '6. Mai 2026'], ['PLÄTZE', '250 · die größte Bread Street Kitchen'], ['KÜCHENCHEF', "Kamarl John · vorher Claridge's"], ['BEEF WELLINGTON', '145 £'], ['JUBILÄUM', 'Ramsays 100. Restaurant']] },
      text: 'Ramsays hundertstes Restaurant, mit 15 Monaten Verspätung eröffnet: britisch-europäische Küche, erstmals ein Fünf-Gänge-Menü der Marke. Frühstück ab 6:30 Uhr, donnerstags bis samstags legen DJs bis 3 Uhr auf.',
      data: [['FRÜHSTÜCK', 'werktags ab 6:30'], ['NACHTS', 'DJs Do–Sa bis 3 Uhr'], ['SPORTSBAR', 'Lizenz rund um die Uhr'], ['DESIGN', 'Russell Sage']] }),
    sec({ id: 'luckycat', name: 'LUCKY CAT', short: 'LEVEL 60', lv: LV[60], cam: cam(mid(LV[60]), 150, 0.4), prism: { pts: slice(0, 0.8), y0: LV[60][0], y1: LV[60][1], col: 'peach' },
      facts: { title: 'LUCKY CAT', sub: 'LEVEL 60 // JAPANISCH · PANASIATISCH', strip: 'hours',
        hours: { label: 'LUCKY CAT', days: [[12, 22], [12, 23], [12, 23], [12, 23], [12, 27], [12, 27], [12, 27]], src: 'OpenTable · Angaben schwanken' },
        rows: [['ERÖFFNET', 'Februar 2025'], ['PLÄTZE', '120 · Privatraum 18'], ['MITTAGSMENÜ', '3 Gänge · 35 £'], ['LUCKY CAT BAR', '60 Plätze · japanischer Whisky'], ['KURIOS', '477 Winkekatzen in einer Woche geklaut']] },
      text: "Londons höchstes Restaurant: offene Küche, Sushi-Bar und jeden Abend DJs. Durch die raumhohen Fenster sieht man Tower Bridge, The Shard und St Paul's. Nebenan die Lucky Cat Bar mit der größten Auswahl an japanischem Whisky der Gruppe.",
      data: [['BAR', 'bis 1 Uhr · Do–So bis 3 Uhr'], ['PRIVATRAUM', 'Spanferkel-Menü 185 £ p. P.'], ['BLICK', "Tower Bridge · Shard · St Paul's"]] }),
    sec({ id: 'rgrhigh', name: 'RESTAURANT GORDON RAMSAY HIGH', short: 'LEVEL 60', lv: LV[60], cam: camAt(mid(LV[60]), slice(0.8, 1), 100, -0.3), prism: { pts: slice(0.8, 1), y0: LV[60][0], y1: LV[60][1], col: 'teal' },
      facts: { title: 'RAMSAY HIGH', sub: 'RESTAURANT GORDON RAMSAY HIGH // LEVEL 60', strip: 'hours',
        hours: { label: 'RESTAURANT GORDON RAMSAY HIGH', days: [null, null, [19, 23], [19, 23], [19, 23], [19, 23], [19, 23]], src: 'Guide Michelin' },
        rows: [['MICHELIN', '1 Stern · seit Februar 2026'], ['PLÄTZE', '12 an der Fenstertheke'], ['KÜCHENCHEF', 'James Goodyear'], ['MENÜ', 'Überraschung · 250 £ p. P.'], ['SITZUNG', 'eine pro Abend · ab 19 Uhr']] },
      text: 'Zwölf Plätze an einer Theke, die nicht zur Küche, sondern zum Fenster schaut. Ein Überraschungsmenü, eine Sitzung pro Abend – und seit Februar 2026 ein Michelin-Stern. Eine Hommage an Ramsays Drei-Sterne-Haus in der Royal Hospital Road.',
      data: [['VORBILD', 'Royal Hospital Road · 3 Sterne'], ['KÜCHE', 'Modern Cuisine (Michelin)']] }),
    sec({ id: 'terrace', name: 'LUCKY CAT TERRACE', short: 'LEVEL 61', lv: LV[61], cam: camAt(mid(LV[61]), slice(0, 0.16), 100, 0.3), prism: { pts: slice(0, 0.16), y0: LV[61][0], y1: LV[61][1], col: 'pink' },
      facts: { title: 'LUCKY CAT TERRACE', sub: 'LEVEL 61 // DIE BAR GANZ OBEN', strip: 'day',
        rows: [['EBENE', '61 · Südecke der Krone'], ['HÖHE', '≈ 272 m'], ['ERÖFFNET', '2025'], ['DACH', 'Schiebedach? Quellen uneins'], ['GEBÄUDE', '278 m · 62 Etagen']] },
      text: 'Die oberste Etage: die Terrassenbar von Lucky Cat. Zur Eröffnung war von einem Schiebedach die Rede; nach anderen Berichten kommt man in 22 Bishopsgate nirgends ins Freie.',
      data: [] }),
  ];
}

// the landmarks of the City and the South Bank, and two restaurants by Piccadilly Circus (sources, read 20 Dec 2026:
// Wikipedia, stpauls.co.uk, the-shard.com, tate.org.uk, shakespearesglobe.com, hrp.org.uk, sis.gov.uk, Hot Dinners,
// Harden's). live: rows the HUD fills from the pages the app fetches (live.js) or from the clock.
function sights() {
  const S = SIGHTS, out = [];
  const one = (id, o) => { if (S[id]) out.push({ id, anchor: [S[id].at[0], o.ay, S[id].at[1]], dur: 16, ...o, facts: { at: S[id].at, ...o.facts } }); };
  // Trafalgar Square (sources, read 20 Dec 2026: Wikipedia, Historic England list entries 1066235/1066236/1217661 via
  // britishlistedbuildings.co.uk, london.gov.uk, nationalgallery.org.uk, Survey of London vol. 20, dove.cccbr.org.uk,
  // Westminster City Council 3 Dec 2026)
  one('trafalgar', { name: 'TRAFALGAR SQUARE', short: 'TRAFALGAR SQ', ay: 52, live: 'trafalgar', dur: 18, cam: { c: S.trafalgar && S.trafalgar.at, a: 1.15, arc: 0.45, r: 125, h: 45, y: 16 },
    facts: { title: 'TRAFALGAR SQUARE', sub: "NELSON'S COLUMN // CHARLES BARRY · WILLIAM RAILTON", where: 'CITY OF WESTMINSTER', strip: 'day',
      rows: [['ANGELEGT', '1840–1845 · Charles Barry'], ['NELSON', '51,6 m bis zum Hut · Statue 5,2 m'], ['LÖWEN', 'Landseer, 1867 · je ≈ 6 m lang'], ['BRUNNEN', 'Lutyens, 1939 · Jellicoe und Beatty'], ['FOURTH PLINTH', '„Lady in Blue“ · Tschabalala Self']] },
    text: 'Der Platz erinnert an die Seeschlacht von Trafalgar 1805. Nelson blickt von seiner Granitsäule Whitehall hinunter zur Admiralität; die Reliefs am Sockel sind aus erbeuteten französischen Kanonen gegossen. Auf dem vierten Sockel wechseln zeitgenössische Werke – seit September 2026 Tschabalala Selfs blaue Bronzefrau.',
    data: [] });
  one('natgallery', { name: 'THE NATIONAL GALLERY', short: 'NATIONAL GALLERY', ay: 34, cam: { c: S.natgallery && S.natgallery.at, a: 1.35, arc: 0.3, r: 150, h: 38, y: 14 },
    facts: { title: 'THE NATIONAL GALLERY', sub: 'GEMÄLDEGALERIE // WILLIAM WILKINS', where: 'TRAFALGAR SQUARE', strip: 'hours',
      hours: { label: 'GEÖFFNET · EINTRITT FREI', days: [[10, 18], [10, 18], [10, 18], [10, 18], [10, 18], [10, 21], [10, 18]], closed: ['12-24', '12-25', '12-26', '01-01'], src: 'nationalgallery.org.uk' },
      rows: [['ERBAUT', '1832–1838'], ['FRONT', '≈ 141 m · Portland-Stein'], ['PORTIKUS', '8 korinthische Säulen'], ['SAMMLUNG', '≈ 2.300 Gemälde · 13.–20. Jh.'], ['SAINSBURY WING', 'Venturi Scott Brown, 1991']] },
    text: 'William Wilkins’ lange Front über dem Platz: ein Portikus mit acht korinthischen Säulen, dahinter die kleine Kuppel, an den Enden zwei Türmchen – Summerson verglich sie mit Uhr und Vasen auf einem Kaminsims. Der Eintritt ist frei, freitags bis 21 Uhr.',
    data: [] });
  one('stmartin', { name: 'ST MARTIN-IN-THE-FIELDS', short: 'ST MARTIN', ay: 62, live: 'stmartin', cam: { c: S.stmartin && S.stmartin.at, a: 2.7, arc: 0.35, r: 115, h: 40, y: 26 },
    facts: { title: 'ST MARTIN-IN-THE-FIELDS', sub: 'PFARRKIRCHE // JAMES GIBBS', where: 'TRAFALGAR SQUARE', strip: 'day',
      rows: [['ERBAUT', '1722–1726'], ['TURM', '59 m · über dem Kirchenboden'], ['PORTIKUS', '6 korinthische Säulen'], ['GLOCKEN', '12 + 1 · Whitechapel, 1988'], ['VORBILD', 'für Kirchen bis nach Amerika']] },
    text: 'James Gibbs setzte den Turm hinter einen Tempelportikus mitten aufs Dach – eine Lösung, die in Neuengland hundertfach nachgebaut wurde. Im Giebel das Wappen Georgs I.; die Krypta ist heute Café, abends gibt es Konzerte bei Kerzenlicht.',
    data: [] });
  one('stpauls', { name: "ST PAUL'S CATHEDRAL", short: "ST PAUL'S", ay: 100, cam: { c: S.stpauls && S.stpauls.at, a: Math.PI / 2 + 0.35, arc: 0.3, r: 270, h: 115, y: 60 },
    facts: { title: "ST PAUL'S CATHEDRAL", sub: 'KATHEDRALE // SIR CHRISTOPHER WREN', where: 'CITY OF LONDON', strip: 'day',
      rows: [['ERBAUT', '1675–1710'], ['HÖHE', '111 m bis zum Kreuz'], ['VORGÄNGER', "Old St Paul's · Brand 1666"], ['GALERIEN', 'Whispering 257 · Golden 528 Stufen'], ['HOCHZEIT', 'Charles und Diana, 1981']] },
    text: 'Christopher Wrens Kathedrale entstand 1675–1710, nachdem der Große Brand von 1666 die gotische Vorgängerin zerstört hatte. Die Kuppel hat drei Schalen: innen die sichtbare Kuppel, darüber ein Ziegelkegel, der die Laterne trägt, außen die Bleikuppel. Bis 1963 war sie Londons höchstes Gebäude.',
    data: [['KUPPEL', '32 Säulen im Tambour'], ['GRAB', 'Wren selbst, in der Krypta']] });
  one('shard', { name: 'THE SHARD', short: 'THE SHARD', ay: 250, live: 'shard', cam: { c: S.shard && S.shard.at, a: -Math.PI / 2 - 0.35, arc: 0.3, r: 560, h: 210, y: 170 },
    facts: { title: 'THE SHARD', sub: 'GLASSPLITTER // RENZO PIANO', where: 'SOUTHWARK', strip: 'hours',
      hours: { label: 'THE VIEW FROM THE SHARD', live: 'shard', days: [[10, 20], [10, 20], [10, 20], [10, 20], [10, 20], [10, 20], [10, 20]], src: 'theviewfromtheshard.com' },
      rows: [['FERTIG', '2012'], ['HÖHE', '310 m · höchstes Haus Großbritanniens'], ['ETAGEN', '95 · davon 72 nutzbar'], ['FASSADE', '≈ 11.000 Glasscheiben'], ['AUSSICHT', 'Etage 68–72 · ≈ 244 m']] },
    text: 'Renzo Pianos „vertikale Stadt“ über der London Bridge Station: Büros, Restaurants, ein Hotel und Wohnungen übereinander. Acht geneigte Glasflächen laufen nach oben zusammen, berühren sich aber nicht – die Spitze bleibt offen wie ein Splitter.',
    data: [] });
  one('gherkin', { name: '30 ST MARY AXE', short: 'GHERKIN', ay: 150, cam: { c: S.gherkin && S.gherkin.at, a: -1.1, arc: 0.3, r: 300, h: 175, y: 95 },
    facts: { title: '30 ST MARY AXE', sub: '„THE GHERKIN“ // FOSTER + PARTNERS', where: 'CITY OF LONDON', strip: 'day',
      rows: [['FERTIG', '2004'], ['HÖHE', '180 m · 41 Etagen'], ['TRAGWERK', 'Stahl-Diagrid an der Fassade'], ['GEBOGENES GLAS', 'nur die Linse ganz oben'], ['VORHER', 'die Baltic Exchange']] },
    text: 'Norman Fosters Turm steht, wo 1992 eine IRA-Bombe die Baltic Exchange zerstörte. Das Stahlgitter der Fassade trägt ihn; die dunklen Spiralen sind Lichtschächte, die Luft und Licht durch die Etagen führen. Ganz oben liegt unter der gläsernen Kuppel eine Bar.',
    data: [] });
  one('walkie', { name: '20 FENCHURCH STREET', short: 'WALKIE-TALKIE', ay: 130, cam: { c: S.walkie && S.walkie.at, a: Math.PI / 2 - 0.75, arc: 0.25, r: 330, h: 110, y: 95 },
    facts: { title: '20 FENCHURCH STREET', sub: '„WALKIE-TALKIE“ // RAFAEL VIÑOLY', where: 'CITY OF LONDON', strip: 'day',
      rows: [['FERTIG', '2014'], ['HÖHE', '160 m · 38 Etagen'], ['OBEN', 'Sky Garden · frei mit Buchung'], ['FORM', 'oben breiter als unten'], ['SPITZNAME 2013', '„Walkie-Scorchie“']] },
    text: 'Der Turm wird nach oben breiter, damit die teuren oberen Etagen mehr Fläche haben. Im Sommer 2013 bündelte die gewölbte Südfassade das Sonnenlicht so stark, dass in der Straße darunter Teile eines Autos schmolzen – seitdem hängen Lamellen davor. Oben unter dem Glasdach: der Sky Garden.',
    data: [] });
  one('tower', { name: 'TOWER OF LONDON', short: 'TOWER', ay: 40, live: 'tower', cam: { c: S.tower && S.tower.at, a: Math.PI / 2 + 0.6, arc: 0.35, r: 190, h: 85, y: 16 },
    facts: { title: 'TOWER OF LONDON', sub: 'FESTUNG // WILHELM DER EROBERER', where: 'AN DER THEMSE', strip: 'day',
      rows: [['WHITE TOWER', 'ab ≈ 1078 · 27 m hoch'], ['WELTERBE', 'seit 1988'], ['KRONJUWELEN', 'im Waterloo Block'], ['RABEN', 'mindestens sechs im Dienst'], ['WÄCHTER', 'die Yeoman Warders']] },
    text: 'Wilhelm der Eroberer ließ den White Tower nach 1066 bauen; seitdem war die Burg Königssitz, Gefängnis, Münzstätte, Zoo und Schatzkammer. Jeden Abend schließen die Yeoman Warders bei der Schlüsselzeremonie die Tore – seit rund 700 Jahren.',
    data: [] });
  one('tate', { name: 'TATE MODERN', short: 'TATE MODERN', ay: 80, live: 'tate', cam: { c: S.tate && S.tate.at, a: -Math.PI / 2 + 0.25, arc: 0.3, r: 300, h: 95, y: 40 },
    facts: { title: 'TATE MODERN', sub: 'MODERNE KUNST // HERZOG & DE MEURON', where: 'BANKSIDE', strip: 'hours',
      hours: { label: 'GALERIE', days: [[10, 18], [10, 18], [10, 18], [10, 18], [10, 18], [10, 18], [10, 18]], closed: ['12-24', '12-25', '12-26'], src: 'tate.org.uk' },
      rows: [['KRAFTWERK', '1947–1963 · Giles Gilbert Scott'], ['MUSEUM', 'seit 2000'], ['SCHORNSTEIN', '99 m'], ['SWITCH HOUSE', '2016 · 64,5 m'], ['EINTRITT', 'Sammlung frei']] },
    text: 'Das Bankside-Kraftwerk von Giles Gilbert Scott – demselben Architekten wie Londons rote Telefonzelle – ging 1981 vom Netz; Herzog & de Meuron bauten es zum Museum um. Durch die alte Turbinenhalle läuft man hinein, obenauf liegt der gläserne Lichtbalken.',
    data: [] });
  one('globe', { name: "SHAKESPEARE'S GLOBE", short: 'GLOBE', ay: 22, live: 'globe', cam: { c: S.globe && S.globe.at, a: -Math.PI / 2 - 0.5, arc: 0.3, r: 120, h: 60, y: 6 },
    facts: { title: "SHAKESPEARE'S GLOBE", sub: 'THEATER // NACHBAU VON 1997', where: 'BANKSIDE', strip: 'day',
      rows: [['ERÖFFNET', '1997 · Idee von Sam Wanamaker'], ['ORIGINAL', '1599 · ≈ 230 m entfernt'], ['DACH', 'erstes Reetdach seit 1666'], ['PLÄTZE', '≈ 1.500 · 700 davon stehend'], ['BÜHNE', 'unter freiem Himmel']] },
    text: 'Ein Rund aus Eichenfachwerk und Kalkputz um einen offenen Hof: Gespielt wird bei Tageslicht und jedem Wetter, die Stehplätze im Hof sind die billigsten. Gleich daneben liegt das Sam Wanamaker Playhouse, ein Theater bei Kerzenlicht.',
    data: [] });
  one('mi6', { name: 'SIS BUILDING', short: 'MI6', ay: 70, zone3: S.mi6 && S.mi6.pts, cam: { c: S.mi6 && S.mi6.at, a: -0.5, arc: 0.3, r: 240, h: 75, y: 25 },
    facts: { title: 'SIS BUILDING', sub: 'MI6 // TERRY FARRELL', where: 'VAUXHALL CROSS', strip: 'day',
      rows: [['FERTIG', '1994'], ['NUTZER', 'Secret Intelligence Service'], ['SPITZNAMEN', '„Legoland“ · „Babylon“'], ['IM FILM', 'Die Welt ist nicht genug · Skyfall'], ['LAGE', 'am Südufer, Vauxhall Bridge']] },
    text: 'Der Sitz des Auslandsgeheimdiensts: gestufte Terrassen aus hellem Beton und grünem Glas, die zur Themse hin abfallen, hinter Gärten und Wassergräben. In „Die Welt ist nicht genug“ (1999) wird er mit einer Rakete beschossen, in „Skyfall“ (2012) gesprengt – beides nur im Film.',
    data: [] });
  const venue = (id, col, o) => { if (S[id]) one(id, { ...o, ay: S[id].h + 14, prism: { pts: S[id].pts, y0: 0, y1: S[id].h + 0.5, col }, cam: { c: S[id].at, a: Math.PI / 2 + 0.4, arc: 0.3, r: 170, h: 110, y: S[id].h / 2, ...(o.cam || {}) } }); };
  venue('fallow', 'green', { name: 'FALLOW', short: 'FALLOW', cam: { c: [-681.6, -887.9], a: -1.2, arc: 0.2, r: 27, h: 4.5, y: 8 },   // the corner with the restaurant, from the street
    facts: { title: 'FALLOW', sub: "RESTAURANT // ST JAMES'S MARKET", where: 'ST JAMES’S · WESTMINSTER', strip: 'day',
      rows: [['GRÜNDER', 'Will Murray · Jack Croft'], ['HIER SEIT', '2021'], ['IDEE', 'nichts verschwenden'], ['ADRESSE', "2 St James's Market"], ['VON BIG BEN', '≈ 1,1 km']] },
    text: 'Will Murray und Jack Croft kochen nach dem Prinzip, möglichst nichts wegzuwerfen: ganze Tiere, ganze Fische, auch die Teile, die sonst im Abfall landen. Nach einer Zeit in der Heddon Street zogen sie 2021 an den St James’s Market, gleich unterhalb des Piccadilly Circus.',
    data: [] });
  venue('kawan', 'peach', { name: 'KAWAN', short: 'KAWAN', cam: { a: 2.557, arc: 0.16, r: 15.5, h: 3.4, y: 4.4 },   // from across Macclesfield Street
    facts: { title: 'KAWAN', sub: 'MALAYSISCH // UNCLE ROGER', where: 'CHINATOWN · SOHO', strip: 'day',
      rows: [['VON', 'Nigel Ng · „Uncle Roger“'], ['KÜCHE', 'malaysisch'], ['ERÖFFNET', '2026'], ['ADRESSE', '12 Macclesfield Street'], ['VON BIG BEN', '≈ 1,3 km']] },
    text: '„Kawan“ heißt auf Malaiisch Freund. Das Restaurant des Comedians Nigel Ng, bekannt als Uncle Roger, liegt mitten in Chinatown, ein paar Schritte von der Shaftesbury Avenue.',
    data: [] });
  // King's Cross and St Pancras (sources, read 21 Dec 2026: Wikipedia, Network Rail, Arup Journal 2/2012, the Historic England
  // list texts; timetable: see tools/osm/timetable_build.py)
  const kx = (t, a, b) => [t, KXS.at(...a), KXS.at(...b)], sp = (t, a, b) => [t, SPS.at(...a), SPS.at(...b)];
  one('kingsx', { name: "KING'S CROSS", short: "KING'S CROSS", anchor: KXS.at(-9, 6, 36), live: 'kingsx', dur: 17, shadow: [-340, -3400], cam: { c: KXS.at(-14, 10).filter((_, i) => i !== 1), a: Math.PI / 2 + 0.2, arc: 0.25, r: 112, h: 34, y: 14 },
    facts: { title: "KING'S CROSS", sub: 'BAHNHOF // LEWIS CUBITT', where: 'CAMDEN · EUSTON ROAD', strip: 'day',
      rows: [['ERÖFFNET', '14. Oktober 1852'], ['HALLEN', 'zwei Tonnen · je 32 m weit'], ['WESTHALLE', '2012 · John McAslan + Partners'], ['UHR', 'im Turm zwischen den Bögen'], ['ZIELE', 'York · Newcastle · Edinburgh']] },
    text: 'Lewis Cubitts Front zeigt, was dahinter liegt: zwei große Bögen für zwei Hallen, einst eine für die Ankunft und eine für die Abfahrt, dazwischen der Uhrturm. Die Züge fahren hier nach dem echten Fahrplan ein und aus.',
    data: [] });
  if (S.kingsx) out.push({ id: 'nine', name: 'GLEIS 9¾', short: 'GLEIS 9¾', anchor: [PLACES.nine.x, 3.35, PLACES.nine.z], dur: 62, live: 'nine', shadow: [-340, -3440],
    // from the square through the south door, past the board and the funnel to the sign; over the footbridge into the shed, out to the north
    cam: { near: 0.3, path: [kx(0, [-65, -16, 5.5], [-65, 30, 5]), kx(4, [-65.5, 6, 3.2], [-68, 50, 5]), kx(8, [-74, 32, 3.6], [-66, 95, 8]), kx(13, [-80, 62, 4.6], [-62, 112, 7]), kx(17.5, [-77, 104, 3.2], [-57, 141, 2.6]), kx(21, [-70.4, 128, 2.5], [-55, 144, 2]), kx(24, [-62.6, 137.6, 2], [-55, 145, 1.8]), kx(28, [-59.7, 144.2, 1.75], [-55, 145.2, 1.6]), kx(32, [-59.2, 141.6, 2.8], [-50, 140, 4]),
      kx(35, [-57.2, 138.6, 5.7], [-40, 138.5, 7.6]), kx(39.5, [-46, 138.5, 8.2], [-15, 138, 7.8]), kx(43, [-30, 138.5, 9.1], [-22, 80, 3]), kx(47.5, [-23.5, 144, 8.9], [-23, 60, 3.5]), kx(52, [-23, 195, 8], [-23, 90, 4]), kx(56, [-23, 250, 7.6], [-22, 130, 6]), kx(60, [-24, 330, 24], [-22, 200, 9]), kx(63, [-24, 385, 44], [-24, 230, 12])] },
    facts: { title: 'GLEIS 9¾', sub: "PLATFORM 9¾ // KING'S CROSS", at: S.kingsx.at, where: "KING'S CROSS · WESTHALLE", strip: 'day',
      rows: [['WO', 'in der Westhalle, neben dem Laden'], ['IM ROMAN', 'zwischen Gleis 9 und 10'], ['WIRKLICHKEIT', '9 und 10 liegen im Anbau'], ['ZUG', 'Hogwarts-Express · 1. September, 11 Uhr'], ['IM FILM', 'Gleis 4 und 5 als Kulisse']] },
    text: 'Der halbe Gepäckwagen steckt in der Wand, darüber das Schild. J. K. Rowling hatte beim Schreiben Euston vor Augen: In King’s Cross liegen die Gleise 9 und 10 nicht nebeneinander in der großen Halle, sondern im Anbau daneben.',
    data: [] });
  if (S.stpancras) out.push({ id: 'barlow', name: 'BARLOW-HALLE', short: 'BARLOW-HALLE', anchor: [PLACES.barlow.x, PLACES.barlow.y, PLACES.barlow.z], dur: 42, live: 'barlow', shadow: [-560, -3380],
    cam: { near: 0.4, path: [sp(0, [-38, 520, 24], [-40, 380, 11]), sp(6, [-38, 445, 13], [-40, 300, 11.5]), sp(14, [-38, 330, 11.8], [-40, 190, 13]), sp(21, [-38.5, 228, 11.8], [-40.5, 90, 17]), sp(28, [-40, 135, 12.5], [-40.5, 10, 21]), sp(34, [-44, 72, 10.5], [-40.5, 8.6, 19]), sp(39, [-49, 50, 10], [-40.5, 8.6, 20])] },
    facts: { title: 'BARLOW-HALLE', sub: 'ST PANCRAS // WILLIAM HENRY BARLOW', at: S.stpancras.at, where: 'ST PANCRAS INTERNATIONAL', strip: 'day',
      rows: [['ERÖFFNET', '1. Oktober 1868'], ['SPANNWEITE', '≈ 74 m · ohne eine Stütze'], ['LÄNGE', '≈ 210 m · 24 Gitterbögen'], ['REKORD', 'damals weiteste Halle der Welt'], ['EUROSTAR', 'seit 14. November 2007']] },
    text: 'Ein einziger Bogen überspannt alle Gleise; seine Füße sind unter den Bahnsteigen verspannt. Unter der großen Uhr umarmt sich Paul Days Bronzepaar „The Meeting Place“, davor leuchtet Tracey Emins „I want my time with you“.',
    data: [] });
  one('stpancras', { name: 'ST PANCRAS', short: 'ST PANCRAS', ay: 60, live: 'stpancras', dur: 18, shadow: [-440, -3240], cam: { c: SPS.at(-52, -8).filter((_, i) => i !== 1), a: 0.8, arc: 0.24, r: 190, h: 74, y: 26 },
    facts: { title: 'ST PANCRAS', sub: 'MIDLAND GRAND HOTEL // GEORGE GILBERT SCOTT', where: 'CAMDEN · EUSTON ROAD', strip: 'day',
      rows: [['HOTEL', '1868–1876 · heute wieder Hotel'], ['UHRTURM', '≈ 76 m bis zur Wetterfahne'], ['STIL', 'viktorianische Neugotik'], ['GERETTET', '1967 · John Betjeman'], ['ZIELE', 'Paris · Brüssel · Amsterdam']] },
    text: 'George Gilbert Scotts Hotel vor der Halle: roter Backstein, heller Haustein, Spitzbögen und ein Wald aus Kaminen. In den 1960ern sollte es abgerissen werden; der Dichter John Betjeman kämpfte mit Erfolg dagegen.',
    data: [] });
  return out;
}
