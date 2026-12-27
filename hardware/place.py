# Puts every part on the board. Run with KiCad's own Python:
#   python hardware/place.py netlist.xml out.kicad_pcb out.geometry
# The geometry file is what the router reads.
import sys, math, os
import xml.etree.ElementTree as ET
import pcbnew
from pcbnew import VECTOR2I, FromMM, ToMM
NET, OUT, GEO = sys.argv[1:4]
HERE = os.path.dirname(os.path.abspath(__file__)); LIB = os.environ.get('KICAD_FOOTPRINTS', 'F:/KiCad/share/kicad/footprints')
W, H = 156.0, 74.0
FX, FY = 86.05, 37.05                                     # centre of the FPGA; its legs then sit on the 0.1 mm grid
P = {                                                      # part: x, y, turn
 'U1': (FX, FY, 0), 'U3': (53, 23, 0), 'U4': (53, 50, 0), 'DS1': (78, 37, 0),
 'U2': (99.5, 61, 90), 'Y1': (84, 61.6, 0),
 'H1': (4.5, 4.5, 0), 'H2': (151.5, 4.5, 0), 'H3': (4.5, 69.5, 0), 'H4': (151.5, 69.5, 0),
 # left hand
 'SW1': (9.2, 27, 0), 'SW2': (28.8, 27, 0), 'SW3': (19, 17.4, 0), 'SW4': (19, 36.6, 0), 'SW8': (19, 3.4, 180),
 'R20': (16.8, 27, 90), 'R21': (21.2, 27, 90), 'R22': (31.5, 17.4, 90), 'R23': (31.5, 36.6, 90),
 # right hand
 'SW5': (145, 22, 0), 'SW6': (131, 30, 0), 'SW7': (138, 42.5, 0), 'R24': (145, 28.5, 0), 'R25': (131, 36.5, 0), 'R26': (147, 42.5, 90),
 'D1': (134, 7, 0), 'R8': (128, 7, 0),
 # plugs along the top
 'J1': (46, 3.0, 90), 'J3': (70, 3.0, 90), 'J4': (81.5, 3.0, 90),
 # power, lower left
 'J5': (15, 70.32, 0), 'J6': (29, 67.2, 0), 'R13': (9.5, 62.6, 90), 'R14': (12.5, 62.6, 90), 'F1': (19.8, 62.4, 90), 'C31': (24, 61.5, 90),
 'U5': (30.5, 57, 0), 'C32': (35.8, 57.5, 90), 'R15': (31, 61.5, 0), 'R16': (5, 58, 90), 'D3': (5, 63, 90),
 'D2': (24, 54.6, 90), 'Q1': (30.2, 51.2, 0), 'R17': (25.3, 49, 90), 'C33': (19, 54.8, 90), 'Q2': (13, 54, 0), 'R19': (8.6, 54.5, 90), 'C34': (8.8, 49, 0), 'R18': (14.5, 48.6, 0),
 # supplies, near the screen plug
 'U6': (108.6, 47.5, 0), 'C35': (108.4, 51.5, 0), 'C36': (108.4, 43.6, 0), 'U7': (109.5, 58.5, 0), 'C38': (109.4, 62.2, 0), 'C39': (109.4, 54.8, 0), 'R30': (108.5, 65.2, 0), 'C37': (103.0, 53.4, 0),
 'C25': (121.5, 58.6, 90), 'R10': (121.5, 46, 90),
 # sound, lower right
 'U8': (133.5, 57, 0), 'C27': (126.5, 54.2, 0), 'C28': (126.5, 57, 0), 'R29': (126.5, 51.4, 0), 'C26': (126.5, 61, 0), 'R28': (126.5, 64, 0), 'R27': (126.5, 67, 0), 'C29': (140, 53.5, 90), 'C30': (143.4, 53.5, 90), 'J7': (139.5, 67.2, 0),
 # memory
 'C20': (44.5, 22.6, 90), 'C21': (61.7, 22.6, 90), 'C22': (44.5, 49.6, 90), 'C23': (61.7, 49.6, 90), 'C24': (53, 36.5, 0), 'R9': (53, 10.6, 0),
 # start-up: flash and pull-ups
 'R1': (93, 58.2, 0), 'R2': (93, 61, 0), 'R3': (93, 63.8, 0), 'R4': (105, 58, 90), 'R5': (74, 10.4, 90), 'R6': (77, 10.4, 90),
 # clock filter, beside legs 53 and 54
 'C2': (84.8, 53.6, 90), 'C1': (81.5, 56.2, 0), 'R7': (75.5, 56.2, 0),
}
board = pcbnew.CreateEmptyBoard(); board.SetCopperLayerCount(4)
root = ET.parse(NET).getroot(); nets, pin_net = {}, {}
for n in root.iter('net'):
    name = n.get('name'); item = pcbnew.NETINFO_ITEM(board, name); board.Add(item); nets[name] = item
    for x in n.findall('node'): pin_net[(x.get('ref'), x.get('pin'))] = name
parts = {}
for c in root.iter('comp'):
    ref = c.get('ref'); lib, fp = c.find('footprint').text.split(':')
    f = pcbnew.FootprintLoad(f'{HERE}/console/fathom.pretty' if lib == 'fathom' else f'{LIB}/{lib}.pretty', fp)
    if f is None: raise SystemExit(f'no footprint {lib}:{fp}')
    f.SetFPID(pcbnew.LIB_ID(lib, fp)); f.SetReference(ref); f.SetValue(c.find('value').text)
    sheet = c.find('sheetpath').get('tstamps'); f.SetPath(pcbnew.KIID_PATH(sheet + c.find('tstamps').text.split()[0]))
    f.SetSheetname(c.find('sheetpath').get('names'))
    for k in ('Datasheet', 'Description'):
        v = next((x.text or '' for x in c.iter('field') if x.get('name') == k), '')
        if not f.HasField(k): continue
        f.SetField(k, v)
    for p in f.Pads():
        nm = pin_net.get((ref, p.GetNumber()))
        if nm: p.SetNet(nets[nm])
    parts[ref] = f; board.Add(f)
# the small capacitor beside each FPGA supply leg, pointing outwards so wires can pass between them
u = parts['U1']; u.SetPosition(VECTOR2I(FromMM(FX), FromMM(FY))); by_side = {}
for num, cap in {27: 'C3', 40: 'C4', 92: 'C5', 111: 'C6', 6: 'C7', 30: 'C8', 46: 'C9', 57: 'C10', 72: 'C11', 89: 'C12', 100: 'C13', 108: 'C14', 123: 'C15', 131: 'C16'}.items():
    q = u.FindPadByNumber(str(num)).GetPosition(); x, y = ToMM(q.x) - FX, ToMM(q.y) - FY
    s = 'L' if x < -10 else 'R' if x > 10 else 'T' if y < -10 else 'B'; by_side.setdefault(s, []).append([y if s in 'LR' else x, cap])
RAD = 15.9
for s, a in by_side.items():
    a.sort()
    for _ in range(50):
        for i in range(len(a) - 1):
            gap = 2.3 - (a[i + 1][0] - a[i][0])
            if gap > 0: a[i][0] -= gap / 2; a[i + 1][0] += gap / 2
    for t, cap in a: P[cap] = {'L': (FX - RAD, FY + t, 180), 'R': (FX + RAD, FY + t, 0), 'T': (FX + t, FY - RAD, 90), 'B': (FX + t, FY + RAD, 270)}[s]
P['C17'] = (69.5, 58.5, 90); P['C18'] = (66, 58.5, 90); P['C19'] = (66, 15, 90)
missing = [r for r in parts if r not in P]
if missing: raise SystemExit('no place for ' + ' '.join(missing))
for r, (x, y, a) in P.items():
    if r not in parts: raise SystemExit('no such part ' + r)
    f = parts[r]; f.SetPosition(VECTOR2I(FromMM(round(x, 2)), FromMM(round(y, 2)))); f.SetOrientationDegrees(a)
# outline with rounded corners
def edge(s): s.SetLayer(pcbnew.Edge_Cuts); s.SetWidth(FromMM(0.1)); board.Add(s)
pt = lambda x, y: VECTOR2I(FromMM(x), FromMM(y)); R = 4.0; k = R * (1 - math.sqrt(.5))
for a, b in (((R, 0), (W - R, 0)), ((W, R), (W, H - R)), ((W - R, H), (R, H)), ((0, H - R), (0, R))):
    s = pcbnew.PCB_SHAPE(board, pcbnew.SHAPE_T_SEGMENT); s.SetStart(pt(*a)); s.SetEnd(pt(*b)); edge(s)
for a, m, b in (((0, R), (k, k), (R, 0)), ((W - R, 0), (W - k, k), (W, R)), ((W, H - R), (W - k, H - k), (W - R, H)), ((R, H), (k, H - k), (0, H - R))):
    s = pcbnew.PCB_SHAPE(board, pcbnew.SHAPE_T_ARC); s.SetArcGeometry(pt(*a), pt(*m), pt(*b)); edge(s)
pcbnew.SaveBoard(OUT, board)
# geometry for the router: P net layers hole kind polygon
with open(GEO, 'w') as g:
    g.write(f'B {W} {H}\n')
    for r, f in parts.items():
        for p in f.Pads():
            ps = pcbnew.SHAPE_POLY_SET(); lay = (1 if p.IsOnLayer(pcbnew.F_Cu) else 0) | (2 if p.IsOnLayer(pcbnew.B_Cu) else 0)
            npth = p.GetAttribute() == pcbnew.PAD_ATTRIB_NPTH; hole = ToMM(max(p.GetDrillSize().x, p.GetDrillSize().y))
            p.TransformShapeToPolygon(ps, pcbnew.F_Cu, 0, FromMM(0.005), pcbnew.ERROR_OUTSIDE); o = ps.Outline(0)
            c = p.GetPosition(); pts = ' '.join(f'{ToMM(o.CPoint(i).x):.4f} {ToMM(o.CPoint(i).y):.4f}' for i in range(o.PointCount()))
            g.write(f'P {r}.{p.GetNumber() or "-"} {p.GetNetname() or "-"} {3 if npth else lay} {hole:.3f} {int(npth)} {ToMM(c.x):.4f} {ToMM(c.y):.4f} {o.PointCount()} {pts}\n')
print(len(parts), 'parts placed')
