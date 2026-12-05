"""Tischuhr mit rundem 5"-LCD (Waveshare, 1080x1080): vier Gehäuse-Entwürfe als STL und 3MF.

Alle Maße in mm. Display-Maße aus der Waveshare-Zeichnung des 5"-Modells: Glas Ø 150, Bildfläche Ø 127,6,
7 mm am Rand, 18 mm mit Platine, hinten 4 x M4 im VESA-Raster 75 x 75. Nur VESA_H (Höhe der M4-Buchsen) ist
geschätzt: am echten Display nachmessen, eintragen und das Skript neu laufen lassen.

Kein Taster: Das Zifferblatt wird per Touch oder SSH gewechselt.

Entwürfe:  a_klassik  rund, gravierte Minutenmarken, Schlitten-Sockel, 12° geneigt
           b_kiesel   rund mit weich gerundeter Kante, runder Kiesel-Sockel, 12° geneigt
           c_block    quadratischer Block mit rundem Fenster, steht ohne Sockel
           d_buegel   rund, drehbar in einem Bügel gelagert (Neigung frei einstellbar)

Aufruf:  python tischuhr.py   (braucht manifold3d + numpy)
Ausgabe: stl/<entwurf>/*.stl, <entwurf>.3mf, ../modelle.js (Rendering) und ../druckteile.js (Downloads im Artefakt)
"""
import base64, json, math, os, struct, zipfile
import numpy as np
from manifold3d import Manifold, CrossSection, JoinType

# ---------------- Display (Waveshare 5" rund) ----------------
GLASS_D  = 150.0   # Deckglas (Zeichnung: 150 ±0,1)
ACTIVE_D = 127.6   # Bildfläche
PANEL_T  = 7.0     # Glas + Panel am Rand
MOD_T    = 18.0    # mit Treiberplatine
VESA     = 75.0    # M4-Buchsen hinten, 75 x 75
VESA_H   = 3.0     # Höhe der Buchsen über der Panelrückseite (GESCHÄTZT, nachmessen)
FOAM     = 0.8     # Luft vor dem Glas für einen 1-mm-Moosgummiring

# ---------------- Gehäuse allgemein ----------------
WINDOW_D = 130.0   # Sichtfenster
FIT      = 0.4     # Spiel rund ums Glas
FRONT_T  = 3.6     # Frontlippe bis zur Glasvorderseite
SEAT_H   = 4.0     # Zentrierkragen fürs Glas
INSERT_D = 4.2     # M3-Gewindeeinsätze (heat-set) für den Rückdeckel
SEG      = 200

GR = GLASS_D / 2 + FIT
W = WINDOW_D / 2

def rotz(m, deg): return m.rotate((0, 0, deg))
def cyl(r, h, seg=96): return Manifold.cylinder(h, r, r, seg)
def circ(r): return CrossSection.circle(r, SEG)
def rsq(s, r): return CrossSection.square((s - 2 * r, s - 2 * r), True).offset(r, JoinType.Round, 2.0, 64)

def revolve(pts, seg=SEG):
    """pts: (r, z) im Uhrzeigersinn -> Rotationskörper um Z."""
    return Manifold.revolve(CrossSection([pts[::-1]]), seg)

def arc(cx, cz, r, a0, a1, n=14):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cz + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]

def engrave_marks(body, top, r_out, n=60, every=5, big=(5.5, 1.6, .6), small=(2.5, .7, .4)):
    cuts = []
    for i in range(n):
        L, w, d = big if i % every == 0 else small
        b = Manifold.cube((L, w, 2 * d), center=True).translate((r_out - L / 2, 0, top))
        cuts.append(rotz(b, 90 - i * 360 / n))
    return body - Manifold.batch_boolean(cuts, 0)

def round_domes(body, inner_r, hU, angles):
    """Schraubdome mit 45°-Stütze unten (Druck mit der Front nach unten)."""
    domeTop = hU - PANEL_T - 7.0
    xc = inner_r - 3.4
    for a in angles:
        d = cyl(4.6, domeTop).translate((xc, 0, 0))
        gus = Manifold.batch_hull([cyl(4.6, 0.2).translate((xc, 0, domeTop - 0.2)),
                                   Manifold.cube((0.6, 6.0, 0.2), center=True).translate((inner_r - 0.3, 0, domeTop + 5.5))])
        hole = cyl(INSERT_D / 2, 9).translate((xc, 0, -0.01))
        body = (body + rotz(d, a) + rotz(gus, a)) - rotz(hole, a)
    return body, [(xc * math.cos(math.radians(a)), xc * math.sin(math.radians(a))) for a in angles]

def cable_notch(body, y, w=13):
    return body - Manifold.cube((w, 12, 9), center=True).translate((0, y, 4))

def tilt_axis(t):
    return (0.0, -math.cos(math.radians(t)), math.sin(math.radians(t)))

# ---------------- Rückdeckel (für alle Entwürfe) ----------------
def back_plate(outline, lip_outer, lip_inner, screws, hU, notch_y, extra_cuts=()):
    plate = outline.extrude(3.0).translate((0, 0, -3.0))
    lip = (lip_outer - lip_inner).extrude(4.0)
    for (x, y) in screws:
        lip = lip - cyl(5.6, 5).translate((x, y, -0.5))
    for c in extra_cuts:
        lip = lip - c
    lip = lip - Manifold.cube((16, 14, 10), center=True).translate((0, notch_y, 2))
    body = plate + lip
    for (x, y) in screws:  # Senkschrauben M3
        body = body - cyl(1.7, 10).translate((x, y, -5)) - Manifold.cylinder(1.8, 3.2, 1.6, 48).translate((x, y, -3.01))
    # Raspberry Pi 5: Lochbild 58 x 49 (Löcher am Ende gegenüber USB/LAN), Abstandshalter 6 mm, M2.5,
    # Bauteile und Lüfter zeigen nach vorn zum Display
    hx, py = -10.0, 0.0
    for sx in (-29, 29):
        for sy in (-24.5, 24.5):
            body = body + (cyl(3.2, 6.0, 48) - cyl(1.25, 6.5, 32).translate((0, 0, 0.5))).translate((hx + sx, py + sy, 0))
    for k in range(-4, 5):  # Lüftungsschlitze
        body = body - Manifold.cube((36, 2.4, 8), center=True).translate((0, py + k * 5.0, -1.5))
    # vier Säulen auf die M4-Buchsen des Displays; M4-Schrauben von außen durch Deckel und Säule
    postTop = hU - PANEL_T - VESA_H - FOAM
    v = VESA / 2
    for sx in (-v, v):
        for sy in (-v, v):
            body = body + cyl(4.8, postTop, 48).translate((sx, sy, 0))
    for sx in (-v, v):
        for sy in (-v, v):
            body = body - cyl(2.25, postTop + 10, 32).translate((sx, sy, -5)) - cyl(4.2, 3.2, 48).translate((sx, sy, -3.01))
    return body, postTop

# ---------------- Innenleben (nur fürs Rendering) ----------------
def internals(hU):
    disp = cyl(GLASS_D / 2, PANEL_T, 160).translate((0, 0, hU - PANEL_T))
    v = VESA / 2
    disp = disp + Manifold.batch_boolean([cyl(3.5, VESA_H, 24).translate((sx, sy, hU - PANEL_T - VESA_H)) for sx in (-v, v) for sy in (-v, v)], 0)
    board = Manifold.cube((90, 58, MOD_T - PANEL_T), center=True).translate((0, 6, hU - PANEL_T - (MOD_T - PANEL_T) / 2))
    pcb = Manifold.cube((85, 56, 1.6), center=True).translate((0, 0, 6.8))
    bits = [Manifold.cube((17, 13, 13.5)).translate((27.5, y - 6.5, 7.6)) for y in (-19, 0)]   # USB
    bits += [Manifold.cube((21, 16, 13.5)).translate((23.5, 10, 7.6))]                          # LAN
    bits += [Manifold.cube((36, 36, 9), center=True).translate((-14, 0, 12.1))]                 # Kühler
    return [('dark', disp, 18), ('pcb', board, 10), ('pcb', pcb, -10), ('metal', Manifold.batch_boolean(bits, 0), -10)]

# ---------------- Entwurf A: Klassik ----------------
def design_klassik():
    RO, DEPTH, inner, TILT = 82.0, 54.0, 79.0, 12.0
    top, hU = DEPTH, DEPTH - FRONT_T
    pts = [(W, hU), (W, top - 0.8), (W + 0.8, top), (RO - 2.0, top), (RO, top - 2.0), (RO, 2.0), (RO - 2.0, 0),
           (inner, 0), (inner, hU - SEAT_H), (GR, hU - SEAT_H), (GR, hU)]
    case = engrave_marks(revolve(pts), top, RO - 5.0)
    case, screws = round_domes(case, inner, hU, (60, 180, 300))
    case = cable_notch(case, -RO + 2)
    back, postTop = back_plate(circ(RO - 0.6), circ(inner - 0.3), circ(inner - 2.3), screws, hU, -RO + 3)
    # Schlitten-Sockel mit schräger Mulde
    base = Manifold.batch_hull([Manifold.cube((RO * 2 + 20, 80, 10), center=True).translate((0, 0, 5)),
                                Manifold.cube((RO * 2 + 14, 74, 12), center=True).translate((0, 0, 6))])
    cradle = Manifold.cube((RO * 1.5, 46, 34), center=True).translate((0, 0, 12 + 17))
    cz = 12 + 12 + RO
    cut = cyl(RO + 0.5, 200, SEG).translate((0, 0, -100)).rotate((90 - TILT, 0, 0)).translate((0, 0, cz))
    stand = (base + cradle) - cut - Manifold.cube((12, 50, 6), center=True).translate((0, 22, 12))
    place = lambda m: m.rotate((90 - TILT, 0, 0)).translate((0, 0, cz))
    return dict(name='Klassik', DEPTH=DEPTH, hU=hU, postTop=postTop, place=place, axis=tilt_axis(TILT),
                case=case, back=back, stands=[('3_sockel', stand, stand)],
                txt=f'Rund, Ø {2*RO:.0f} mm, {DEPTH:.0f} mm tief · gravierte Minutenmarken · Schlitten-Sockel {2*RO+20:.0f} × 80 mm, 12° geneigt')

# ---------------- Entwurf B: Kiesel ----------------
def design_kiesel():
    RO, DEPTH, inner, RF, TILT = 84.0, 50.0, 79.0, 10.0, 12.0
    top, hU = DEPTH, DEPTH - FRONT_T
    outer = arc(RO - RF, top - RF, RF, 90, 0, 16) + arc(RO - 3, 3, 3, 0, -90, 6)
    pts = [(W, hU), (W, top - 0.8), (W + 0.8, top)] + outer + [(inner, 0), (inner, hU - SEAT_H), (GR, hU - SEAT_H), (GR, hU)]
    case = revolve(pts)
    case, screws = round_domes(case, inner, hU, (60, 180, 300))
    case = cable_notch(case, -RO + 2)
    back, postTop = back_plate(circ(RO - 3.6), circ(inner - 0.3), circ(inner - 2.3), screws, hU, -RO + 3)
    # runder Kiesel-Sockel: flache Linse, in die die Uhr schräg einsinkt
    cz = 16 + RO
    puck = Manifold.batch_hull([cyl(56, 0.5, 128), cyl(62, 18, 128).translate((0, 0, 3)), cyl(54, 0.5, 128).translate((0, 0, 32))])
    solid = revolve([(0, 0), (0, top)] + arc(RO - RF + .6, top - RF, RF, 90, 0, 16) + arc(RO - 3 + .6, 3, 3, 0, -90, 6))
    solid = solid + cyl(RO + 0.6, 260, SEG).translate((0, 0, -259))   # nach hinten verlängert
    place = lambda m: m.translate((0, 0, -DEPTH / 2)).rotate((90 - TILT, 0, 0)).translate((0, 0, cz))
    stand = puck - place(solid) - Manifold.cube((12, 60, 7), center=True).translate((0, 34, 3))
    return dict(name='Kiesel', DEPTH=DEPTH, hU=hU, postTop=postTop, place=place, axis=tilt_axis(TILT),
                case=case, back=back, stands=[('3_sockel', stand, stand)],
                txt=f'Rund, Ø {2*RO:.0f} mm, {DEPTH:.0f} mm tief · weich gerundete Frontkante · runder Sockel Ø 124 mm, 12° geneigt')

# ---------------- Entwurf C: Block ----------------
def design_block():
    S, RC, DEPTH, WALL = 176.0, 16.0, 56.0, 3.0
    top, hU = DEPTH, DEPTH - FRONT_T
    body = rsq(S, RC).extrude(top - 3)
    body = body + Manifold.batch_hull([rsq(S, RC).extrude(0.1).translate((0, 0, top - 3.1)), rsq(S - 6, RC - 3).extrude(0.1).translate((0, 0, top - 0.1))])
    body = body - rsq(S - 2 * WALL, RC - WALL).extrude(hU - SEAT_H + 1).translate((0, 0, -1))
    body = body - cyl(GR, SEAT_H + 0.01, SEG).translate((0, 0, hU - SEAT_H))
    body = body - revolve([(0, hU - 1), (0, top + 1), (W + 0.8, top + 1), (W + 0.8, top), (W, top - 0.8), (W, hU - 1)])
    body = engrave_marks(body, top, 79.0, n=12, every=3, big=(9.0, 2.0, .7), small=(5.0, 1.2, .5))
    # Schraubdome in den Ecken, bis an die Frontplatte (außerhalb des Glases, keine Stütze nötig)
    c = S / 2 - WALL - 6.0
    screws = [(sx * c, sy * c) for sx in (-1, 1) for sy in (-1, 1)]
    for (x, y) in screws:
        body = body + cyl(5.0, hU - SEAT_H).translate((x, y, 0)) - cyl(INSERT_D / 2, 9).translate((x, y, -0.01))
    body = body - Manifold.cube((14, 12, 9), center=True).translate((0, -S / 2 + 1, 4))
    back, postTop = back_plate(rsq(S - 1.2, RC - 0.6), rsq(S - 2 * WALL - 0.6, RC - WALL - 0.3), rsq(S - 2 * WALL - 4.6, RC - WALL - 2.3),
                               screws, hU, -S / 2 + 3)
    place = lambda m: m.rotate((90, 0, 0)).translate((0, 0, S / 2))
    return dict(name='Block', DEPTH=DEPTH, hU=hU, postTop=postTop, place=place, axis=tilt_axis(0),
                case=body, back=back, stands=[],
                txt=f'Quadratisch, {S:.0f} × {S:.0f} mm, {DEPTH:.0f} mm tief · zwölf Stundenstriche · steht ohne Sockel, Front senkrecht')

# ---------------- Entwurf D: Bügel ----------------
def design_buegel():
    RO, DEPTH, inner, TILT = 82.0, 54.0, 79.0, 10.0
    top, hU = DEPTH, DEPTH - FRONT_T
    pts = [(W, hU), (W, top - 0.8), (W + 0.8, top), (RO - 6.5, top), (RO - 5.5, top - 1.0), (RO - 5.5, top - 2.0), (RO - 1.2, top - 2.0),
           (RO, top - 3.2), (RO, 1.2), (RO - 1.2, 0), (inner, 0), (inner, hU - SEAT_H), (GR, hU - SEAT_H), (GR, hU)]
    case = revolve(pts)
    case, screws = round_domes(case, inner, hU, (90, 210, 330))
    case = cable_notch(case, -RO + 2)
    # Lagerböcke bei 3 und 9 Uhr für M4-Gewindeeinsätze (Ø 5,6), unten mit 45°-Stütze; bleiben hinter dem Panel
    ZP, BT = 20.0, 37.0
    blk = Manifold.cube((9.5, 14, BT)).translate((inner - 9.0, -7, 0))
    gus = Manifold.batch_hull([Manifold.cube((9.5, 14, 0.2)).translate((inner - 9.0, -7, BT - 0.2)),
                               Manifold.cube((0.6, 14, 0.2)).translate((inner - 0.3, -7, BT + 8.8))])
    b = blk + gus
    case = case + b + rotz(b, 180)
    for s in (-1, 1):
        x0 = RO + 1 - 12 if s > 0 else -(RO + 1)
        case = case - cyl(2.8, 12, 32).rotate((0, 90, 0)).translate((x0, 0, ZP))
    cuts = [Manifold.cube((14, 18, 10), center=True).translate((s * (inner - 4), 0, 2)) for s in (-1, 1)]
    back, postTop = back_plate(circ(RO - 0.6), circ(inner - 0.3), circ(inner - 2.3), screws, hU, -RO + 3, cuts)
    # Bügel: liegend gedruckt (Bogen in XY, 16 mm dick), steckt unten in einem Fuß
    RIN, ROUT, TH = RO + 3.5, RO + 15.5, 16.0
    RM = (RIN + ROUT) / 2
    a0, a1, n = 168.0, 372.0, 120
    ang = [math.radians(a0 + (a1 - a0) * i / n) for i in range(n + 1)]
    poly = [(RIN * math.cos(a), RIN * math.sin(a)) for a in ang] + [(ROUT * math.cos(a), ROUT * math.sin(a)) for a in ang[::-1]]
    cs = CrossSection([poly])
    if cs.area() <= 0:
        cs = CrossSection([poly[::-1]])
    for a in (a0, a1):
        cs = cs + CrossSection.circle((ROUT - RIN) / 2, 48).translate((RM * math.cos(math.radians(a)), RM * math.sin(math.radians(a))))
    arch = cs.extrude(TH)
    for s in (-1, 1):  # Lagerbohrung Ø 4,4 quer durch das Bügelende (auf Höhe der Uhrmitte)
        arch = arch - cyl(2.2, 40, 32).rotate((0, 90, 0)).translate((s * RM - 20, 0, TH / 2))
    FOOT_T, SLOT = 10.0, 6.0
    cz = (FOOT_T - SLOT) + ROUT
    to_world = lambda m: m.translate((0, 0, -TH / 2)).rotate((90, 0, 0)).translate((0, 0, cz))
    arch_w = to_world(arch)
    footS = CrossSection.square((96, 66), True).offset(10, JoinType.Round, 2.0, 48)
    foot = Manifold.batch_hull([footS.extrude(0.1), footS.offset(-2, JoinType.Round, 2.0, 48).extrude(0.1).translate((0, 0, FOOT_T - 0.1))])
    foot = foot - to_world(cs.offset(0.25, JoinType.Round, 2.0, 32).extrude(TH + 0.5).translate((0, 0, -0.25)))
    place = lambda m: m.translate((0, 0, -ZP)).rotate((90 - TILT, 0, 0)).translate((0, 0, cz))
    return dict(name='Bügel', DEPTH=DEPTH, hU=hU, postTop=postTop, place=place, axis=tilt_axis(TILT),
                case=case, back=back, stands=[('3_buegel', arch, arch_w), ('4_fuss', foot, foot)],
                txt=f'Rund, Ø {2*RO:.0f} mm, {DEPTH:.0f} mm tief · abgesetzter Rand · drehbar im Bügel (M4-Schrauben als Achse) · Fuß 116 × 86 mm')

# ---------------- Export ----------------
def mesh_arrays(m):
    mg = m.to_mesh()
    v = np.asarray(mg.vert_properties)[:, :3].astype(np.float32)
    f = np.asarray(mg.tri_verts).astype(np.int64)
    return v, f

def write_stl(path, m):
    v, f = mesh_arrays(m)
    tri = v[f]
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    ln = np.linalg.norm(n, axis=1, keepdims=True); ln[ln == 0] = 1; n = (n / ln).astype(np.float32)
    with open(path, 'wb') as fh:
        fh.write(b'Tischuhr'.ljust(80, b' '))
        fh.write(struct.pack('<I', len(f)))
        rec = np.zeros(len(f), dtype=[('n', '<f4', 3), ('v', '<f4', (3, 3)), ('a', '<u2')])
        rec['n'] = n; rec['v'] = tri
        fh.write(rec.tobytes())

def write_3mf(path, parts):
    objs, items = [], []
    for i, (name, m) in enumerate(parts, 1):
        v, f = mesh_arrays(m)
        vs = ''.join(f'<vertex x="{a:.4f}" y="{b:.4f}" z="{c:.4f}"/>' for a, b, c in v)
        ts = ''.join(f'<triangle v1="{a}" v2="{b}" v3="{c}"/>' for a, b, c in f)
        objs.append(f'<object id="{i}" name="{name}" type="model"><mesh><vertices>{vs}</vertices><triangles>{ts}</triangles></mesh></object>')
        items.append(f'<item objectid="{i}" transform="1 0 0 0 1 0 0 0 1 {((i - 1) % 2) * 230} {((i - 1) // 2) * 230} 0"/>')
    model = ('<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="de-DE" '
             'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>' + ''.join(objs) +
             '</resources><build>' + ''.join(items) + '</build></model>')
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>')
        z.writestr('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>')
        z.writestr('3D/3dmodel.model', model)

def pack(m):
    """Mesh fürs Rendering: Positionen als Int16 in 1/50 mm, Indizes Uint16/Uint32, beides base64."""
    v, f = mesh_arrays(m)
    q = np.round(v * 50).astype(np.int16)
    idx = f.astype(np.uint16 if len(v) < 65536 else np.uint32)
    return dict(p=base64.b64encode(q.tobytes()).decode(), i=base64.b64encode(idx.tobytes()).decode(), w=idx.dtype.itemsize)

if __name__ == '__main__':
    here = os.path.dirname(os.path.abspath(__file__))
    out, prt = {}, {}
    for key, fn in (('a_klassik', design_klassik), ('b_kiesel', design_kiesel), ('c_block', design_block), ('d_buegel', design_buegel)):
        d = fn()
        os.makedirs(os.path.join(here, 'stl', key), exist_ok=True)
        parts = [('1_gehaeuse_front', d['case'].mirror((0, 0, 1)).translate((0, 0, d['DEPTH']))),
                 ('2_rueckdeckel', d['back'].translate((0, 0, 3.0)))] + [(n, p) for n, p, _ in d['stands']]
        print(f"--- {key}")
        for name, m in parts:
            bb = m.bounding_box()
            print(f'  {name:18s} tris={m.num_tri():7d} vol={m.volume()/1000:6.1f} cm3 genus={m.genus():3d} '
                  f'size={bb[3]-bb[0]:.1f} x {bb[4]-bb[1]:.1f} x {bb[5]-bb[2]:.1f}  {m.status()}')
            write_stl(os.path.join(here, 'stl', key, name + '.stl'), m)
        write_3mf(os.path.join(here, key + '.3mf'), parts)
        prt[key] = [dict(n=name, **pack(m)) for name, m in parts]
        screw = round(d['postTop'] - 0.2 + 6.0)
        print(f"  Säulen {d['postTop']:.1f} mm, M4-Schrauben ca. {screw} mm")
        # Rendering: Teile in Einbaulage (Z oben, Front nach -Y), mit Richtung für die Explosionsansicht
        P, ax = d['place'], np.array(d['axis'])
        rp = [dict(tag='case', ex=list(ax * 45), **pack(P(d['case']))),
              dict(tag='back', ex=list(ax * -40), **pack(P(d['back'])))]
        for tag, m, e in internals(d['hU']):
            rp.append(dict(tag=tag, ex=list(ax * e), **pack(P(m))))
        for n, _, mw in d['stands']:
            rp.append(dict(tag='stand', ex=[0, 0, 0], **pack(mw)))
        bb = P(Manifold.cube((0.02, 0.02, 0.02), center=True).translate((0, 0, d['hU']))).bounding_box()
        c = [(bb[k] + bb[k + 3]) / 2 for k in range(3)]
        out[key] = dict(name=d['name'], txt=d['txt'], screw=screw, parts=rp, screen=dict(c=c, n=list(map(float, ax)), r=ACTIVE_D / 2, g=GLASS_D / 2))
    with open(os.path.join(here, '..', 'modelle.js'), 'w', encoding='utf-8') as fh:
        fh.write('window.MODELLE=' + json.dumps(out, separators=(',', ':')) + ';\n')
    with open(os.path.join(here, '..', 'druckteile.js'), 'w', encoding='utf-8') as fh:
        fh.write('window.DRUCKTEILE=' + json.dumps(prt, separators=(',', ':')) + ';\n')
    print('fertig')
