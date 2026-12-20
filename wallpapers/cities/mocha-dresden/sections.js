// sections.js: the tour through Dresden, one place after another. anchor: where the label and the line from the card
// point (city frame: x east, z south, from the Frauenkirche); cam: the camera's arc (centre c, bearing a ± arc, distance
// r, height h, looking at height y; bearing 0 = east of the place, π/2 = south, −π/2 = north); prism: the place's outline
// coloured in on the ground; live: the card's data come from live.js / city.js.
// Facts: Stiftung Frauenkirche Dresden, Staatliche Kunstsammlungen Dresden, Semperoper, Landeshauptstadt Dresden,
// PEGELONLINE (WSV), Wikipedia.
import { SIGHTS, BRIDGES, STATS } from './city.js';

const de = (n) => n.toLocaleString('de-DE');
const out = [];
// a place built from the map or by hand: skipped when the map lacks it
function one(id, o) {
  const S = SIGHTS[id] || (o.bridge && BRIDGES[o.bridge]);
  if (!S) return;
  const at = S.at, c = o.cam.c || at;
  out.push({ id, dur: 16, ...o, anchor: [at[0], o.ay ?? S.ay ?? 30, at[1]], cam: { ...o.cam, c },
    zone: o.prismH && S.pts ? S.pts : null,   // the ground plan it stands on, coloured in
    facts: o.facts && { ...o.facts, at } });
}

// ---------------------------------------------------------------------------------------------- the old town from above
one('frauenkirche', { name: 'DRESDEN', short: 'ALTSTADT', ay: 40, dur: 20, cam: { a: -Math.PI / 2 - 0.55, arc: 0.3, r: 700, h: 330, y: 0 },
  facts: { title: 'DRESDEN', sub: 'ELBFLORENZ // LANDESHAUPTSTADT SACHSENS', where: 'AN DER ELBE', strip: 'day',
    rows: [['ERSTE ERWÄHNUNG', '1206'], ['RESIDENZ', 'der Wettiner seit 1485'], ['ZERSTÖRT', '13./14. Februar 1945'], ['EINWOHNER', '≈ 566.000'], ['MODELL', `OpenStreetMap · ${de(STATS.buildings)} Gebäude`]] },
  text: 'Die Altstadt am Südufer der Elbe: Kuppel und Türme, die Canaletto im 18. Jahrhundert malte. Im Februar 1945 brannte sie fast vollständig nieder; Semperoper, Zwinger, Schloss und zuletzt die Frauenkirche wurden über Jahrzehnte wieder aufgebaut. Alles ringsum ist aus OpenStreetMap gebaut – jedes Haus mit Höhe und Dachform.',
  data: [['GEBÄUDE', `${de(STATS.buildings)} aus der Karte`], ['BÄUME', de(STATS.trees)], ['STRASSEN · GLEISE', `${STATS.roadKm} km mit Verkehr · ${STATS.tramKm} km Straßenbahn`]] });
one('frauenkirche', { name: 'FRAUENKIRCHE', short: 'FRAUENKIRCHE', ay: 70, prismH: 24, dur: 18, cam: { a: -Math.PI / 2 + 0.6, arc: 0.35, r: 190, h: 60, y: 45 },
  facts: { title: 'FRAUENKIRCHE', sub: 'GEORGE BÄHR // „STEINERNE GLOCKE“', where: 'NEUMARKT', strip: 'day',
    rows: [['BAUZEIT', '1726 – 1743'], ['EINSTURZ', '15. Februar 1945'], ['WIEDERAUFBAU', '1994 – 2005 · Weihe 30. Okt.'], ['HÖHE', '91,24 m bis zum Kreuz'], ['KUPPEL', 'Sandstein · ≈ 12.200 t']] },
  text: 'George Bährs Kirche trägt eine Kuppel aus Stein, ohne Holz- oder Eisengerüst: die „Steinerne Glocke“. Nach dem Luftangriff stürzte sie am Morgen des 15. Februar 1945 ein; der Trümmerberg blieb fast 50 Jahre liegen. Beim Wiederaufbau wurden die alten Steine an ihre alten Plätze gesetzt – das sind die dunklen in der hellen Fassade.',
  data: [['ALTE STEINE', '≈ 45 % der Außenwände'], ['TURMKREUZ', 'Geschenk aus Großbritannien'], ['SPENDEN', '≈ 115 Mio. € von 180 Mio. €']] });
const FZ = SIGHTS.fuerstenzug && SIGHTS.fuerstenzug.wall, fzA = FZ ? Math.atan2(FZ.uz * (FZ.ux > 0 ? 1 : -1) + FZ.nz * 0.35, FZ.ux * (FZ.ux > 0 ? 1 : -1) + FZ.nx * 0.35) : -Math.PI / 2;
one('fuerstenzug', { name: 'FÜRSTENZUG', short: 'FÜRSTENZUG', ay: 8, dur: 16, cam: { a: fzA, arc: 0.08, r: 62, h: 9, y: 6 },
  facts: { title: 'FÜRSTENZUG', sub: 'MEISSNER PORZELLAN // AUGUSTUSSTRASSE', where: 'LANGER GANG', strip: 'day',
    rows: [['LÄNGE', '102 m'], ['FLIESEN', '≈ 23.000 · Meissen, 1904–1907'], ['ENTWURF', 'Wilhelm Walther, 1872–1876'], ['HERRSCHER', '35 Wettiner · 1127 bis 1904'], ['1945', 'nahezu unbeschadet']] },
  text: 'Das größte Porzellanbild der Welt: 35 Markgrafen, Herzöge, Kurfürsten und Könige aus dem Haus Wettin reiten über die Wand des Langen Gangs, dazu Gelehrte, Künstler, Handwerker und Kinder. Walthers Sgraffito verwitterte schnell und wurde deshalb auf Porzellanfliesen übertragen.',
  data: [] });
one('schloss', { name: 'RESIDENZSCHLOSS', short: 'SCHLOSS', ay: 95, prismH: 28, dur: 18, cam: { a: 0.7, arc: 0.45, r: 230, h: 105, y: 35 },
  facts: { title: 'RESIDENZSCHLOSS', sub: 'HAUSMANNSTURM // GRÜNES GEWÖLBE', where: 'TASCHENBERG', strip: 'hours',
    hours: { label: 'MUSEEN', days: [[10, 18], null, [10, 18], [10, 18], [10, 18], [10, 18], [10, 18]], closed: ['12-24'], src: 'skd.museum · dienstags Ruhetag' },
    rows: [['SITZ', 'Wettiner von 1485 bis 1918'], ['HAUSMANNSTURM', '100,27 m · ältester Teil um 1400'], ['MUSEEN', 'Grünes Gewölbe · Rüstkammer'], ['WIEDERAUFBAU', 'seit 1986'], ['KUPPELDACH', 'Kleiner Schlosshof, 2008']] },
  text: 'Fünf Jahrhunderte lang regierten hier die Wettiner. Im Schloss liegen heute das Historische und das Neue Grüne Gewölbe, Augusts des Starken Schatzkammer, dazu Rüstkammer, Türckische Cammer und Münzkabinett. Vom Hausmannsturm sieht man über die ganze Altstadt.',
  data: [['EINBRUCH', '25. November 2019 · Grünes Gewölbe'], ['WIEDER DA', 'die meisten Stücke seit 2022']] });
one('hofkirche', { name: 'KATHOLISCHE HOFKIRCHE', short: 'HOFKIRCHE', ay: 80, prismH: 30, dur: 16, cam: { a: -Math.PI / 2 + 0.2, arc: 0.35, r: 230, h: 60, y: 40 },
  facts: { title: 'KATHEDRALE SS. TRINITATIS', sub: 'HOFKIRCHE // GAETANO CHIAVERI', where: 'SCHLOSSPLATZ', strip: 'day',
    rows: [['BAUZEIT', '1739 – 1755'], ['TURM', '86 m · bis zum Kreuz'], ['FIGUREN', '78 Heilige · je 3–3,5 m'], ['ORGEL', 'Gottfried Silbermanns letzte'], ['GRUFT', 'Wettiner · Herz Augusts des Starken']] },
  text: 'Der katholisch gewordene Kurfürst baute seine Hofkirche im protestantischen Dresden – über einen Gang ist sie mit dem Schloss verbunden. Die Heiligen auf den Balustraden schuf Lorenzo Mattielli. Seit 1980 ist sie Kathedrale des Bistums Dresden-Meißen.',
  data: [] });
one('semperoper', { name: 'SEMPEROPER', short: 'SEMPEROPER', ay: 45, prismH: 30, dur: 18, live: 'semper', cam: { a: 0.95, arc: 0.4, r: 140, h: 42, y: 18 },
  facts: { title: 'SEMPEROPER', sub: 'GOTTFRIED SEMPER // STAATSOPER DRESDEN', where: 'THEATERPLATZ', strip: 'shows',
    rows: [['ERSTER BAU', '1841 · abgebrannt 1869'], ['ZWEITER BAU', '1871 – 1878'], ['WIEDERERÖFFNET', '13. Februar 1985'], ['PLÄTZE', '≈ 1.300'], ['ORCHESTER', 'Sächsische Staatskapelle']] },
  text: 'Gottfried Semper baute das Opernhaus zweimal; den zweiten Bau führte sein Sohn Manfred aus. Über dem Portal lenkt Dionysos mit Ariadne ein Pantherviergespann. Hier wurden Wagners „Holländer“ und „Tannhäuser“ und neun Opern von Richard Strauss uraufgeführt.',
  data: [] });
one('zwinger', { name: 'ZWINGER', short: 'ZWINGER', ay: 30, prismH: 18, dur: 18, cam: { a: Math.PI / 2 + 0.6, arc: 0.3, r: 250, h: 120, y: 8 },
  facts: { title: 'ZWINGER', sub: 'PÖPPELMANN · PERMOSER // BAROCK', where: 'OSTRA-ALLEE', strip: 'hours',
    hours: { label: 'MUSEEN', days: [[10, 18], null, [10, 18], [10, 18], [10, 18], [10, 18], [10, 18]], closed: ['12-24'], src: 'skd.museum · dienstags Ruhetag' },
    rows: [['BAUZEIT', '1710 – 1728'], ['ARCHITEKT', 'Matthäus Daniel Pöppelmann'], ['FIGUREN', 'Balthasar Permoser'], ['KRONENTOR', 'mit der polnischen Krone'], ['GALERIE', 'Alte Meister · Sixtinische Madonna']] },
  text: 'Ein Festplatz für August den Starken, gebaut im Graben der alten Festung – daher der Name. Pavillons und Galerien umrahmen den Hof; auf dem Kronentor sitzt die polnische Königskrone auf vier Adlern. Die Nordseite schließt Sempers Galeriebau mit Raffaels Sixtinischer Madonna.',
  data: [['GLOCKENSPIEL', '40 Glocken aus Meissener Porzellan'], ['NYMPHENBAD', 'Brunnengrotte im Westen']] });
one('reiter', { name: 'GOLDENER REITER', short: 'GOLDENER REITER', ay: 9, dur: 14, cam: { a: -0.25, arc: 0.45, r: 32, h: 9, y: 6 },
  facts: { title: 'GOLDENER REITER', sub: 'AUGUST DER STARKE // NEUSTÄDTER MARKT', where: 'INNERE NEUSTADT', strip: 'day',
    rows: [['GETRIEBEN', '1732–34 · Ludwig Wiedemann'], ['ENTWURF', 'Jean Joseph Vinache'], ['FIGUR', 'Kupferblech, vergoldet'], ['BLICK', 'nach Nordosten, Richtung Polen'], ['NEU VERGOLDET', '2003 · 2020']] },
  text: 'August der Starke, Kurfürst von Sachsen und König von Polen, als römischer Cäsar auf einem Löwenfell. Das Pferd steigt, der Schweif stützt es; der Reiter blickt nach Nordosten, nach Polen. Die Figur ist kein Guss: Ludwig Wiedemann trieb sie aus Kupferblech über ein Eisengerüst. Die Schwerthülle ist seit November zur Reparatur abgenommen.',
  data: [] });
one('bruehl', { name: 'BRÜHLSCHE TERRASSE', short: 'BRÜHLSCHE TERRASSE', ay: 34, dur: 16, cam: { a: -Math.PI / 2 - 0.2, arc: 0.35, r: 260, h: 55, y: 15 },
  facts: { title: 'BRÜHLSCHE TERRASSE', sub: '„BALKON EUROPAS“ // KUNSTAKADEMIE', where: 'AM TERRASSENUFER', strip: 'day',
    rows: [['GARTEN', 'Heinrich von Brühl ab 1739'], ['ÖFFENTLICH', 'seit 1814'], ['KUNSTAKADEMIE', 'Constantin Lipsius, 1894'], ['GLASKUPPEL', '„Zitronenpresse“ · Fama obenauf'], ['DARUNTER', 'Festungswälle von 1550']] },
  text: 'Auf dem alten Festungswall legte Graf Brühl seinen Garten an; seit 1814 darf jeder über die Terrasse hoch über der Elbe gehen. Die gerippte Glaskuppel der Kunstakademie nennen die Dresdner Zitronenpresse, auf ihr steht die vergoldete Fama.',
  data: [] });
one('albertinum', { name: 'ALBERTINUM', short: 'ALBERTINUM', ay: 34, prismH: 28, dur: 14, cam: { a: Math.PI / 2 + 0.2, arc: 0.3, r: 220, h: 70, y: 15 },
  facts: { title: 'ALBERTINUM', sub: 'GALERIE NEUE MEISTER // SKULPTURENSAMMLUNG', where: 'BRÜHLSCHE TERRASSE', strip: 'hours',
    hours: { label: 'MUSEUM', days: [[10, 18], null, [10, 18], [10, 18], [10, 18], [10, 18], [10, 18]], closed: ['12-24'], src: 'skd.museum · dienstags Ruhetag' },
    rows: [['ZEUGHAUS', '1559 – 1563'], ['MUSEUM', '1884 – 1887 · nach König Albert'], ['SAMMLUNG', 'Romantik bis Gegenwart'], ['NACH 2002', 'Depot über der Flut'], ['WIEDERERÖFFNET', '2010']] },
  text: 'Das alte Zeughaus wurde unter König Albert zum Museum. Caspar David Friedrich, Otto Dix und Gerhard Richter hängen hier. Nach der Flut von 2002, als die Depots im Keller vollliefen, bekam der Innenhof ein Dach mit einem Archiv darüber – hochwassersicher.',
  data: [] });
one('augustus', { bridge: 'augustus', name: 'AUGUSTUSBRÜCKE', short: 'AUGUSTUSBRÜCKE', ay: 8, dur: 16, live: 'pegel', cam: { a: 0.8, arc: 0.3, r: 260, h: 25, y: 2 },
  facts: { title: 'AUGUSTUSBRÜCKE', sub: 'SANDSTEINBÖGEN // WILHELM KREIS', where: 'ÜBER DIE ELBE', strip: 'pegel',
    rows: [['ERSTE BRÜCKE', 'um 1275 · Stein'], ['HEUTIGE', '1907 – 1910'], ['BÖGEN', 'neun · Elbsandstein'], ['SANIERT', '2017 – 2022'], ['STRASSENBAHN', 'Linien 4 · 8 · 9']] },
  text: 'An dieser Stelle führt seit dem Mittelalter eine Brücke über die Elbe – eine der ältesten in Mitteleuropa. Wilhelm Kreis ersetzte die barocke Brücke Pöppelmanns durch weniger, weitere Bögen, damit die Schiffe besser durchkamen. Seit der Sanierung gehört sie Straßenbahn, Rad und Fuß.',
  data: [] });
one('yenidze', { name: 'YENIDZE', short: 'YENIDZE', ay: 50, prismH: 24, dur: 16, cam: { a: Math.PI / 2 + 0.6, arc: 0.35, r: 200, h: 70, y: 35 },
  facts: { title: 'YENIDZE', sub: 'TABAKMOSCHEE // MARTIN HAMMITZSCH', where: 'FRIEDRICHSTADT', strip: 'day',
    rows: [['BAUZEIT', '1908 – 1909'], ['BAUHERR', 'Hugo Zietz · Zigarettenfabrik'], ['KUPPEL', 'Buntglas · 20 m hoch'], ['MINARETT', 'der Fabrikschornstein'], ['HEUTE', 'Büros · Lesungen in der Kuppel']] },
  text: 'Fabrikbauten mit Schornsteinen waren in der Altstadt nicht erlaubt – also tarnte Hugo Zietz seine Zigarettenfabrik als Moschee und den Schornstein als Minarett. Der Name stammt von der Tabakregion Yenidze im damaligen Osmanischen Reich. Nachts leuchtet die bunte Glaskuppel.',
  data: [] });
one('kreuzkirche', { name: 'KREUZKIRCHE', short: 'KREUZKIRCHE', ay: 80, prismH: 22, dur: 16, cam: { a: -0.4, arc: 0.35, r: 150, h: 58, y: 44 },
  facts: { title: 'KREUZKIRCHE', sub: 'KREUZCHOR // ALTMARKT', where: 'AN DER KREUZKIRCHE', strip: 'day',
    rows: [['KIRCHE', 'Neubau ab 1764 · Weihe 1792'], ['TURM', '92 m'], ['KREUZCHOR', 'seit über 800 Jahren'], ['1945', 'ausgebrannt'], ['INNEN', 'Rauputz seit 1955']] },
  text: 'Die evangelische Hauptkirche der Stadt, Heimat des Dresdner Kreuzchors. Im Siebenjährigen Krieg von preußischen Kanonen zerstört und neu gebaut, 1945 ausgebrannt; innen ließ man den rauen Putz der Notzeit bewusst stehen.',
  data: [] });
one('striezel', { name: 'STRIEZELMARKT', short: 'STRIEZELMARKT', ay: 18, dur: 16, live: 'market', cam: { a: Math.PI / 2 + 0.5, arc: 0.35, r: 170, h: 60, y: 6 },
  facts: { title: 'DRESDNER STRIEZELMARKT', sub: 'WEIHNACHTSMARKT // ALTMARKT', where: 'ALTMARKT', strip: 'market',
    rows: [['ERSTMALS', '1434'], ['PYRAMIDE', 'Erzgebirgische Stufenpyramide · 14,62 m'], ['STOLLENFEST', 'Samstag vor dem 2. Advent'], ['BUDEN', '≈ 230'], ['NAME', 'vom „Striezel“, dem Stollen']] },
  text: 'Einer der ältesten Weihnachtsmärkte Deutschlands. Mitten darin dreht sich die erzgebirgische Stufenpyramide; zum Stollenfest wird ein riesiger Christstollen durch die Altstadt gefahren und angeschnitten. Außerhalb der Adventszeit ist der Altmarkt ein offener Platz.',
  data: [] });
one('rathaus', { name: 'NEUES RATHAUS', short: 'RATHAUS', ay: 85, dur: 16, cam: { a: Math.PI / 2 - 0.5, arc: 0.35, r: 290, h: 70, y: 78 },
  facts: { title: 'NEUES RATHAUS', sub: 'RATHAUSTURM // RATHAUSMANN', where: 'DR.-KÜLZ-RING', strip: 'day',
    rows: [['BAUZEIT', '1905 – 1910'], ['ARCHITEKTEN', 'Karl Roth · Edmund Bräter'], ['TURM', '100,3 m mit Figur'], ['RATHAUSMANN', '5,05 m · Richard Guhr, 1908'], ['AUSSICHT', 'Rundgang in 68 m · 16 Tugenden']] },
  text: 'Auf dem Turm steht der vergoldete Rathausmann und streckt seine Hand segnend über die Stadt. Nach 1945 stand er auf dem ausgebrannten Turm über der Trümmerwüste – ein berühmtes Foto von Richard Peter. Vom Turm aus geht der Blick über die ganze Altstadt.',
  data: [] });
one('waldschloesschen', { bridge: 'waldschloesschen', name: 'WALDSCHLÖSSCHENBRÜCKE', short: 'WALDSCHLÖSSCHEN', ay: 10, dur: 16, cam: { a: Math.PI + 0.5, arc: 0.3, r: 460, h: 130, y: 0 },
  facts: { title: 'WALDSCHLÖSSCHENBRÜCKE', sub: 'STAHLBOGEN // WELTERBE VERLOREN', where: 'ÜBER DIE ELBWIESEN', strip: 'pegel',
    rows: [['ERÖFFNET', '24. August 2013'], ['LÄNGE', '636 m · Bogen 148 m'], ['BÜRGERENTSCHEID', '2005 · 68 % dafür'], ['WELTERBE', 'am 25. Juni 2009 aberkannt'], ['KOSTEN', '≈ 180 Mio. €']] },
  text: 'Das Dresdner Elbtal stand seit 2004 auf der Welterbeliste der UNESCO. Die Stadt baute die Brücke über die Elbwiesen trotzdem, nach einem Bürgerentscheid – und verlor 2009 den Titel. Es war erst das zweite Mal, dass eine Stätte von der Liste gestrichen wurde.',
  data: [] });
one('blaueswunder', { bridge: 'blaueswunder', name: 'BLAUES WUNDER', short: 'BLAUES WUNDER', ay: 26, dur: 18, cam: { a: Math.PI / 2 + 0.9, arc: 0.35, r: 300, h: 45, y: 8 },
  facts: { title: 'BLAUES WUNDER', sub: 'LOSCHWITZER BRÜCKE // CLAUS KÖPCKE', where: 'BLASEWITZ – LOSCHWITZ', strip: 'pegel',
    rows: [['BAUZEIT', '1891 – 1893'], ['SPANNWEITE', '141,5 m · kein Pfeiler im Fluss'], ['GESAMT', '≈ 280 m'], ['BAUART', 'versteifte Hängebrücke aus Stahl'], ['1945', 'Sprengung verhindert']] },
  text: 'Die Hängebrücke von Claus Köpcke und Hans Manfred Krüger spannt sich ohne Pfeiler im Fluss über die Elbe – das galt 1893 als technisches Wunder. Im Mai 1945 sollte sie gesprengt werden; zwei Dresdner durchtrennten die Zündleitungen. Ob sie wirklich von Anfang an blau war, ist bis heute umstritten.',
  data: [['OBERHALB', 'Standseilbahn und Schwebebahn'], ['DAMPFER', 'Anlegestelle Blasewitz']] });
// the Elbe last: the gauge, and the steamers at their landing stages below the terrace
one('frauenkirche', { name: 'DIE ELBE', short: 'ELBE', ay: 2, dur: 18, live: 'elbe', cam: { c: [60, -240], a: Math.PI + 0.35, arc: 0.25, r: 300, h: 2000, y: 0 },   // high above: the city plan round the river
  facts: { title: 'DIE ELBE', sub: 'PEGEL DRESDEN // ELBE-KM 55,6', where: 'AUGUSTUSBRÜCKE', strip: 'pegel',
    rows: [['MITTEL', '156 cm (2011–2020)'], ['REKORD', '940 cm · 17. August 2002'], ['NIEDRIGSTER', '21 cm · 1947 und 1952'], ['PEGELNULL', '102,70 m ü. NHN'], ['DAMPFER', 'älteste Raddampferflotte der Welt']] },
  text: 'Die Elbe fließt in einem weiten Bogen durch die Stadt; die Wiesen an ihren Ufern sind Überschwemmungsgebiet und wurden nie bebaut. Der Wasserspiegel hier im Modell folgt dem Pegel an der Augustusbrücke, live alle 15 Minuten. Von April bis Oktober fahren die Raddampfer der Sächsischen Dampfschiffahrt.',
  data: [] });
// keep the first view of the tour in place, then the rest; the Elbe's own section anchors on the river
const elbe = out.find((s) => s.name === 'DIE ELBE'); if (elbe) { elbe.anchor = [60, 2, -240]; elbe.id = 'elbe'; elbe.facts.at = [60, -240]; }
const overview = out.find((s) => s.name === 'DRESDEN'); if (overview) overview.id = 'dresden';
export const SECTIONS = out;
