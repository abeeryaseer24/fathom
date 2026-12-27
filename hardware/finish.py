# Adds the copper the router found, the ground and 3.3 V sheets, the labels and the picture on the back.
#   python hardware/finish.py placed.kicad_pcb tracks.txt out.kicad_pcb
import sys, math
import pcbnew
from pcbnew import VECTOR2I, FromMM, ToMM
b = pcbnew.LoadBoard(sys.argv[1]); W, H = 156.0, 74.0
pt = lambda x, y: VECTOR2I(FromMM(x), FromMM(y)); nets = b.GetNetsByName(); F, B = pcbnew.F_Cu, pcbnew.B_Cu
for l in dict.fromkeys(open(sys.argv[2])):
    a = l.split(); n = nets[a[1]]
    if a[0] == 'T':
        t = pcbnew.PCB_TRACK(b); t.SetLayer(F if a[2] == '0' else B); t.SetWidth(FromMM(float(a[3]))); t.SetStart(pt(float(a[4]), float(a[5]))); t.SetEnd(pt(float(a[6]), float(a[7])))
    else:
        t = pcbnew.PCB_VIA(b); t.SetPosition(pt(float(a[2]), float(a[3]))); t.SetWidth(FromMM(0.6)); t.SetDrill(FromMM(0.3)); t.SetLayerPair(F, B)
    t.SetNet(n); b.Add(t)
def zone(layer, net, prio=0):
    z = pcbnew.ZONE(b); z.SetLayer(layer); z.SetNet(nets[net]); z.SetLocalClearance(FromMM(0.2)); z.SetMinThickness(FromMM(0.2)); z.SetThermalReliefGap(FromMM(0.25)); z.SetThermalReliefSpokeWidth(FromMM(0.3))
    z.SetIslandRemovalMode(pcbnew.ISLAND_REMOVAL_MODE_ALWAYS); z.SetAssignedPriority(prio); o = z.Outline(); o.NewOutline()
    for x, y in ((0.5, 0.5), (W - 0.5, 0.5), (W - 0.5, H - 0.5), (0.5, H - 0.5)): o.Append(FromMM(x), FromMM(y))
    b.Add(z)
zone(pcbnew.In1_Cu, 'GND'); zone(pcbnew.In2_Cu, '+3V3'); zone(F, 'GND'); zone(B, 'GND')
b.SetLayerName(pcbnew.In1_Cu, 'Ground'); b.SetLayerName(pcbnew.In2_Cu, 'Power'); b.SetLayerType(pcbnew.In1_Cu, pcbnew.LT_POWER); b.SetLayerType(pcbnew.In2_Cu, pcbnew.LT_POWER)

# labels ----------------------------------------------------------------------
S = pcbnew.F_SilkS; box = lambda r: (ToMM(r.GetLeft()), ToMM(r.GetTop()), ToMM(r.GetRight()), ToMM(r.GetBottom())); taken = []
def hit(a, g=0.12): return a[0] < 0.4 or a[1] < 0.4 or a[2] > W - 0.4 or a[3] > H - 0.4 or any(a[0] < t[2] + g and a[2] > t[0] - g and a[1] < t[3] + g and a[3] > t[1] - g for t in taken)
for f in b.GetFootprints():
    for p in f.Pads(): taken.append(box(p.GetBoundingBox()))
    for g in f.GraphicalItems():
        if g.GetLayer() == S: taken.append(box(g.GetBoundingBox()))
def text(s, x, y, size=1.0, layer=S, angle=0, thick=None, left=False):
    t = pcbnew.PCB_TEXT(b); t.SetText(s); t.SetLayer(layer); t.SetTextSize(VECTOR2I(FromMM(size), FromMM(size))); t.SetTextThickness(FromMM(thick or size * 0.15)); t.SetPosition(pt(x, y)); t.SetTextAngleDegrees(angle)
    if left: t.SetHorizJustify(pcbnew.GR_TEXT_H_ALIGN_LEFT)
    if layer == pcbnew.B_SilkS: t.SetMirrored(True)
    b.Add(t)
    if layer == S: taken.append(box(t.GetBoundingBox()))
    return t
for s, x, y, z in (('A', 139, 18.2, 1.8), ('B', 125, 26.2, 1.8), ('START', 138, 47.6, 1.2), ('POWER', 27, 3.6, 1), ('RUN', 138.5, 7, 0.9), ('CHARGE', 6.0, 66.0, 0.7), ('USB', 21.5, 71.5, 0.9), ('BATTERY', 34.2, 63.8, 0.8), ('SPEAKER', 140.5, 64.4, 0.8), ('PROGRAM', 41.0, 1.4, 0.7), ('SERIAL', 68.6, 9.4, 0.7), ('SPARE', 78.2, 1.4, 0.7)): text(s, x, y, z)
text('+', 25.7, 66.9, 1.2); text('-', 34.5, 66.9, 1.2)
for ref, names in {'J1': '3V3 GND CS CLK IN OUT RST DONE', 'J3': 'GND TX RX', 'J4': '3V3 GND 0 1 2 3 4 5 6 7'}.items():
    f = b.FindFootprintByReference(ref)
    for i, n in enumerate(names.split()):
        q = f.FindPadByNumber(str(i + 1)).GetPosition(); t = text(n, ToMM(q.x), 6.2, 0.7, angle=90)
text('FATHOM', 146.5, 57, 2.0, angle=90, thick=0.3)
fail = []
for f in sorted(b.GetFootprints(), key=lambda f: -f.GetPadCount()):
    r = f.Reference(); ref = f.GetReference()
    if ref[0] == 'H' or ref == 'DS1': r.SetVisible(False); continue
    c = f.GetCourtyard(F).BBox(); x0, y0, x1, y1 = box(c); cx, cy = (x0 + x1) / 2, (y0 + y1) / 2; r.SetTextSize(VECTOR2I(FromMM(0.7), FromMM(0.7))); r.SetTextThickness(FromMM(0.11)); r.SetKeepUpright(False); ok = False
    cand = [(cx, y0 - 0.45, 0), (cx, y1 + 0.45, 0), (x0 - 0.45, cy, 90), (x1 + 0.45, cy, 90)] + [(cx + d, y, 0) for d in (-1.5, 1.5, -3, 3) for y in (y0 - 0.45, y1 + 0.45)] + [(x, cy + d, 90) for d in (-1.5, 1.5, -3, 3) for x in (x0 - 0.45, x1 + 0.45)] + [(x0 - 1.2, cy, 0), (x1 + 1.2, cy, 0)] + ([(cx, cy, 0)] if ref[0] == 'U' else [])
    for x, y, a in cand:
        r.SetTextAngleDegrees(a); r.SetPosition(pt(x, y)); t = box(r.GetBoundingBox())
        if not hit(t): taken.append(t); ok = True; break
    if not ok: fail.append(ref); r.SetLayer(pcbnew.F_Fab)
print('labels without room on the board:', ' '.join(fail) or 'none')

# the picture on the back: the submarine from the game over the sea floor, drawn in white ink ------------------------------
BS = pcbnew.B_SilkS; keep = []
for f in b.GetFootprints():
    for p in f.Pads():
        if p.IsOnLayer(B) or p.GetAttribute() == pcbnew.PAD_ATTRIB_NPTH: x0, y0, x1, y1 = box(p.GetBoundingBox()); keep.append((x0 - .3, y0 - .3, x1 + .3, y1 + .3))
FONT = {'F': ['11111', '10000', '10000', '11110', '10000', '10000', '10000'], 'A': ['01110', '10001', '10001', '11111', '10001', '10001', '10001'], 'T': ['11111', '00100', '00100', '00100', '00100', '00100', '00100'], 'H': ['10001', '10001', '10001', '11111', '10001', '10001', '10001'], 'O': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'], 'M': ['10001', '11011', '10101', '10101', '10001', '10001', '10001']}
def note(s, x, y, z): x0, y0, x1, y1 = box(text(s, x, y, z, BS).GetBoundingBox()); keep.append((x0 - .4, y0 - .3, x1 + .4, y1 + .3))
for k in (2, 4, 6): note(f'{k * 25} m', W - 13, 8.15 + k * 8, 1.1)
note('A computer built from one switch upwards', W - 78, 25.2, 1.3); note('Plumb processor, RV32I', W - 97, 48, 1.1); note('Rev 0.1', W - 139, 9.6, 1.1)
note('3.7 V lithium cell with its own protection. Check + and - before plugging in.', W - 95, 4.6, 0.9)
def ink(x0, y0, x1, y1): # seen from the back, so x runs the other way
    x0, x1 = W - x1, W - x0
    if x0 < 0.6 or y0 < 0.6 or x1 > W - 0.6 or y1 > H - 0.6 or ((x0 < 4 or x1 > W - 4) and y1 > H - 4) or any(x0 < k[2] and x1 > k[0] and y0 < k[3] and y1 > k[1] for k in keep): return
    s = pcbnew.PCB_SHAPE(b, pcbnew.SHAPE_T_RECT); s.SetLayer(BS); s.SetStart(pt(x0, y0)); s.SetEnd(pt(x1, y1)); s.SetFilled(True); s.SetWidth(0); b.Add(s)
def run(rows, x, y, p):
    for j, r in enumerate(rows):
        i = 0
        while i < len(r):
            if r[i] in '1#':
                k = i
                while k < len(r) and r[k] in '1#': k += 1
                m = i # break long runs so that a pad only costs a small piece
                while m < k: e = min(k, m + 3); ink(x + m * p, y + j * p, x + e * p, y + (j + 1) * p); m = e
                i = k
            else: i += 1
for i, ch in enumerate('FATHOM'): run(FONT[ch], 47 + i * 10.8, 9.5, 1.7)
SUB = '''.......##........
.......##........
.....######......
..###########....
.###############.
###..###..###....
###..###..###....
##############...
.################
..############...'''.split('\n')
run(SUB, 17, 26.5, 1.2)
import random; random.seed(3); P = 0.8 # sea floor: dots get closer together with depth
def floor(x): return 60 - 9 * math.exp(-((x - 12) / 14) ** 2) - 15 * math.exp(-((x - 150) / 20) ** 2) + 2.2 * math.sin(x / 7) + 1.2 * math.sin(x / 2.9)
BAY = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
for i in range(int(W / P)):
    for j in range(int(H / P)):
        x, y = i * P, j * P; d = y - floor(x)
        if d >= 0 and (d < P * 1.5 or min(1, .12 + d / 24) * 16 > BAY[j % 4][i % 4]): ink(x, y, x + P, y + P)
        else: # the lamp in front of the submarine
            a = x - 43
            if a > 0 and abs(y - 33 - a * 0.22) < 0.8 + a * 0.16 and d < 0 and a < 62 and (1 - a / 62) * 8 > BAY[j % 4][i % 4]: ink(x, y, x + P * .7, y + P * .7)
for k in range(1, 7): # depth marks
    y = 8 + k * 8; ink(3, y, 6 if k % 2 else 9, y + 0.3)
t = b.GetTitleBlock(); t.SetTitle('Fathom console'); t.SetRevision('0.1'); t.SetDate('2026-12-27'); t.SetCompany('Fathom'); t.SetComment(0, 'Draft. Not reviewed for manufacture.')
pcbnew.ZONE_FILLER(b).Fill(b.Zones()); pcbnew.SaveBoard(sys.argv[3], b); print('saved', sys.argv[3])
# colour and layers, which KiCad's Python cannot set
def cu(n, t): return f'(layer "{n}" (type "copper") (thickness {t}))'
def di(n, k, t): return f'(layer "dielectric {n}" (type "{k}") (thickness {t}) (material "FR4") (epsilon_r 4.4) (loss_tangent 0.02))'
stack = '(stackup (layer "F.SilkS" (type "Top Silk Screen") (color "White")) (layer "F.Paste" (type "Top Solder Paste")) (layer "F.Mask" (type "Top Solder Mask") (color "#0A0C10F0") (thickness 0.01)) ' + ' '.join([cu('F.Cu', 0.035), di(1, 'prepreg', 0.2104), cu('In1.Cu', 0.0152), di(2, 'core', 1.065), cu('In2.Cu', 0.0152), di(3, 'prepreg', 0.2104), cu('B.Cu', 0.035)]) + ' (layer "B.Mask" (type "Bottom Solder Mask") (color "#0A0C10F0") (thickness 0.01)) (layer "B.Paste" (type "Bottom Solder Paste")) (layer "B.SilkS" (type "Bottom Silk Screen") (color "White")) (copper_finish "ENIG") (dielectric_constraints no))'
s = open(sys.argv[3], encoding='utf8').read(); i = s.index('(setup') + 6; open(sys.argv[3], 'w', encoding='utf8', newline='\n').write(s[:i] + '\n\t\t' + stack + s[i:])
