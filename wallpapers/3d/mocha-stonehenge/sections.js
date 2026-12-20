// sections.js: what the HUD explains, one part after another. explode: the stones float apart while it is shown;
// layers: which layers glow; anchor: the point the label points at ([x, y, z] before the layer's lift).
// Facts: English Heritage, stonesofstonehenge.org.uk, Wikipedia, Nash et al. 2020 (Science Advances),
// Clarke et al. 2024 (Nature), Thom et al. 1974 (axis).
import { AXIS_AZ, R } from './stones.js';
const rad = Math.PI / 180;
const at = (az, r, y = 0) => [Math.sin(az * rad) * r, y, -Math.cos(az * rad) * r];

export const SECTIONS = [
  { id: 'henge', name: 'HENGE: GRABEN UND WALL', short: 'HENGE', anchor: at(150, R.ditch, 0.3), layer: null, explode: false,
    text: 'Der älteste Teil, um 3000 v. Chr.: ein runder Graben, mit Geweihhacken in den Kalk gehauen; der Aushub bildet den Wall innen.',
    data: [['DURCHMESSER', '≈ 110 m'], ['ALTER', '≈ 5.000 Jahre']] },
  { id: 'aubrey', name: 'AUBREY-LÖCHER', short: 'AUBREY-LÖCHER', anchor: at(205, R.aubrey, 0.2), layer: null, explode: false,
    text: '56 Gruben im Kreis, benannt nach John Aubrey (17. Jh.). Sie enthielten Leichenbrand: Stonehenge war auch ein Friedhof.',
    data: [['ANZAHL', '56'], ['KREIS', '≈ 87 m']] },
  { id: 'axis', name: 'SONNENACHSE UND AVENUE', short: 'ACHSE', anchor: at(AXIS_AZ, 95, 0.3), layer: null, explode: false,
    text: 'Die Anlage ist auf den Sonnenaufgang zur Sommer- und den Untergang zur Wintersonnenwende ausgerichtet. Die Avenue führt die Achse 3 km weit zum Avon.',
    data: [['ACHSE', '49,95° / 229,95°'], ['AVENUE', '≈ 12 m breit']] },
  { id: 'heel', name: 'HEEL STONE', short: 'HEEL STONE', anchor: at(50.9, R.heel, 4.6), layer: 'aussen', explode: false,
    text: 'Ein unbehauener Sarsen-Block draußen an der Achse, rund 30 t schwer, um 27° zum Kreis geneigt. Mittsommer steigt die Sonne nahe über ihm auf.',
    data: [['HÖHE', '≈ 4,7 m'], ['ABSTAND', '77 m']] },
  { id: 'sarsen', name: 'SARSEN-KREIS', short: 'SARSEN-KREIS', anchor: at(AXIS_AZ + 126, R.sarsen, 3.4), layer: 'sarsen', layers: ['sarsen'], explode: true,
    text: '30 Pfeiler aus Sarsen-Sandstein, je ≈ 25 t, um 2500 v. Chr. aus den West Woods 25 km nördlich herangeschafft. 17 stehen noch.',
    data: [['PFEILER', '17 von 30 stehen'], ['DURCHMESSER', '≈ 30 m']] },
  { id: 'lintel', name: 'DECKSTEINE', short: 'DECKSTEINE', anchor: at(AXIS_AZ, R.sarsen, 4.5), layer: 'lintel', layers: ['lintel'], explode: true,
    text: 'Ein geschlossener Ring aus 30 gebogenen Decksteinen, verbunden wie Holz: Zapfen und Loch auf den Pfeilern, Nut und Feder untereinander.',
    data: [['ERHALTEN', '6 von 30'], ['OBERKANTE', '≈ 4,9 m']] },
  { id: 'blueC', name: 'BLAUSTEIN-KREIS', short: 'BLAUSTEINE', anchor: at(AXIS_AZ + 70, R.blue, 1.6), layer: 'blueC', layers: ['blueC'], explode: true,
    text: 'Kleinere Steine aus den Preseli-Bergen in Wales, 225 km entfernt – über Land und vielleicht übers Meer. Ursprünglich rund 80, heute 43.',
    data: [['HERKUNFT', 'Preseli, Wales'], ['GEWICHT', '≈ 2 t']] },
  { id: 'tri', name: 'TRILITHEN', short: 'TRILITHEN', anchor: at(AXIS_AZ + 180, 9.0, 7.0), layer: 'triL', layers: ['tri', 'triL'], explode: true,
    text: 'Fünf Tore aus zwei Pfeilern und einem Sturz, als Hufeisen zum Nordosten offen, zur Achse hin immer höher. Der Große Trilith misst 7,3 m.',
    data: [['STEHEN', '3 von 5 komplett'], ['STEINE', 'bis ≈ 30 t']] },
  { id: 'blueH', name: 'BLAUSTEIN-HUFEISEN', short: 'HUFEISEN', anchor: at(250, 6.6, 2.2), layer: 'blueH', layers: ['blueH'], explode: true,
    text: '19 sorgfältig geglättete Blausteine im Inneren, bis 2,6 m hoch. Sie wurden bis um 1600 v. Chr. mehrfach umgestellt.',
    data: [['URSPRÜNGLICH', '19'], ['GRÖSSTER', '≈ 2,6 m']] },
  { id: 'altar', name: 'ALTARSTEIN', short: 'ALTARSTEIN', anchor: at(AXIS_AZ + 180, 4.6, 0.5), layer: 'altar', layers: ['altar'], explode: true,
    text: 'Ein 6-t-Sandstein, 4,9 m lang, zerbrochen unter Stein 55 und 156. 2024 dem Nordosten Schottlands zugeordnet – inzwischen wieder umstritten.',
    data: [['MASSE', '4,9 × 1,0 × 0,5 m'], ['HERKUNFT', 'umstritten']] },
  { id: 'station', name: 'STATIONSSTEINE', short: 'STATIONSSTEINE', anchor: at(AXIS_AZ + 180 + 67.4, R.aubrey, 1.2), layer: 'aussen', explode: false,
    text: 'Vier Steine als Rechteck im Seitenverhältnis 5:12, die kurzen Seiten parallel zur Achse. Zwei sind erhalten, zwei nur als Hügel markiert.',
    data: [['ERHALTEN', '91 und 93'], ['RECHTECK', '5 : 12']] },
  { id: 'sun', name: 'SONNE JETZT', short: 'SONNE', anchor: null, layer: null, explode: false, live: true,
    text: '', data: [] },
];
