// The inside of the cells near the camera: every transistor of each one, in the usual layout colours
// (red gates, green and ochre silicon, blue metal). On and off come from the machine's own wires.
import { hex, PAPER, FOG, mix } from './theme.js';
const POLY = hex('#b3343f'), NDIF = hex('#3d8a52'), PDIF = hex('#b08433'), METAL = hex('#3f78b0'), RAIL = hex('#6d8ea3'), BACK = hex('#0c2430'), OFF = hex('#0d1f29'), WELL = hex('#14313d');
const PY = 0.25, PH = 0.2, NY = -0.25, NH = 0.12;

export function buildTransistors(W, v) {
  const M = W.M, P = M.chip.pitch, b = W.trans.begin(), t = W.cellText.begin(), movers = [];
  const R = Math.max(1.4, v.H * Math.max(1, W.w / W.h) * 0.75);
  const near = M.cells.filter(c => Math.abs(c.x - v.c[0]) < R + c.w / 2 && Math.abs(c.y - v.c[1]) < R * 0.85).sort((p, q) => (p.x - v.c[0]) ** 2 + (p.y - v.c[1]) ** 2 - (q.x - v.c[0]) ** 2 - (q.y - v.c[1]) ** 2).slice(0, 70);
  for (const c of near) {
    if (b.n > 8300) break;
    const K = M.kinds[c.kind], n = M.cellNodes(c.i), x0 = c.x - c.w / 2, arrive = c.level / M.chip.depth;
    const val = k => ({ was: n.before[k] === 1 ? 1 : 0, now: n.after[k] === 1 ? 1 : 0, arrive }), X = i => x0 + (i + 1) * P;
    const mine = c === W.focusCell, far = !mine, tint = far ? q => mix(q, BACK, 0.62) : q => q, glow = far ? 0.3 : 1;
    b.add(c.x, c.y + 0.25, 0.012, c.w, 0.42, 0.012, tint(WELL));
    b.add(c.x, c.y + 0.44, 0.12, c.w, 0.07, 0.03, tint(RAIL), { metal: 0.5, layer: 0.5, live: 0.55 * glow, was: 1, now: 1 });
    b.add(c.x, c.y - 0.44, 0.12, c.w, 0.07, 0.03, tint(RAIL), { metal: 0.5, layer: 0.5, live: 0.55 * glow });
    const spots = new Map(), spot = (node, x, y) => (spots.get(node) || spots.set(node, []).get(node)).push([x, y]);
    for (const pm of [1, 0]) {
      const row = K.tr.filter(q => q[0] === pm), y = c.y + (pm ? PY : NY), h = pm ? PH : NH, D = tint(pm ? PDIF : NDIF);
      row.forEach(([, g, l, r, col], i) => {
        const x = X(col), nx = row[i + 1], share = nx && nx[2] === r, prev = row[i - 1], shared = prev && prev[3] === l;
        // silicon to the left (unless the neighbour already drew it) and to the right
        if (!shared) { b.add(x - P * 0.4, y, 0.03, P * 0.3, h, 0.03, D, { live: 0.22 * glow, ...val(l) }); spot(l, x - P * 0.4, y); }
        if (share) { b.add(x + P * 0.5, y, 0.03, P * 0.5, h, 0.03, D, { live: 0.22 * glow, ...val(r) }); spot(r, x + P * 0.5, y); }
        else { b.add(x + P * 0.4, y, 0.03, P * 0.3, h, 0.03, D, { live: 0.22 * glow, ...val(r) }); spot(r, x + P * 0.4, y); }
        const on = k => (k[g] === (pm ? 0 : 1) ? 1 : 0), a = on(n.before), z = on(n.after);
        b.add(x, y, 0.034, P * 0.5, h * 0.9, 0.03, OFF, { live: far ? 0.45 : 1, was: a, now: z, arrive });
        if (z && (n.before[l] !== n.after[l] || n.before[r] !== n.after[r])) movers.push({ x0: x - P * 0.45, x1: x + P * 0.45, y, h, arrive, up: n.after[l] === 1 ? 1 : 0 });
        const both = K.tr.find(q => q[0] !== pm && q[4] === col && q[1] === g);
        // the gate: one red stripe over both transistors when they share an input, otherwise one each
        if (pm && both) b.add(x, c.y, 0.075, P * 0.16, 0.76, 0.03, tint(POLY), { live: 0.3 * glow, layer: 1, ...val(g) });
        else if (!both) b.add(x, y + (pm ? -0.035 : 0.035), 0.075, P * 0.16, h + 0.13, 0.03, tint(POLY), { live: 0.3 * glow, layer: 1, ...val(g) });
        if (pm || !both) spot(g, x, both ? c.y : y + (pm ? -0.13 : 0.11));
        if (mine) { t.add(z ? 'on' : 'off', x + P * 0.13, pm ? c.y + 0.375 : c.y - 0.375, 0.1, 0.034, z ? [1, 0.55, 0.76] : FOG); if (pm || !both) t.add(K.nodes[g], x - P * 0.12, both ? c.y - 0.145 : y + (pm ? -0.16 : 0.12), 0.16, 0.042, PAPER, { align: 1 }); }
      });
    }
    // metal: rails get short stubs, everything else a strap along its own track
    let track = 0;
    const names = [...spots.keys()].filter(k => k > 1 && spots.get(k).length > 1);
    for (const [k, list] of spots) {
      if (k < 2) { const y = c.y + (k ? 0.42 : -0.42); for (const [x, yy] of list) { b.add(x, (y + yy) / 2, 0.125, 0.03, Math.abs(y - yy) + 0.03, 0.02, tint(RAIL), { metal: 0.5, layer: 0.5, live: 0.55 * glow, was: k, now: k }); b.add(x, yy, 0.08, 0.026, 0.026, 0.08, tint(RAIL), { metal: 0.5, layer: 0.3 }); } continue; }
      if (list.length < 2) continue;
      const y = c.y + 0.11 - (track++ + 0.5) * 0.25 / Math.max(5, names.length), xs = list.map(p => p[0]), a = Math.min(...xs), z = Math.max(...xs), o = { metal: 0.35, live: 0.62 * glow, ...val(k) }, MET = tint(METAL);
      b.add((a + z) / 2, y, 0.15, z - a + 0.018, 0.014, 0.014, MET, { ...o, layer: 3 });
      for (const [x, yy] of list) { if (Math.abs(yy - y) > 0.02) b.add(x, (y + yy) / 2, 0.135, 0.014, Math.abs(y - yy) + 0.014, 0.012, MET, { ...o, layer: 2.6 }); b.add(x, yy, 0.09, 0.024, 0.024, 0.07, MET, { ...o, layer: 1.6 }); }
      if (mine && (k === K.output || K.tr.length < 14)) t.add(K.nodes[k] + (k === K.output ? ' = ' + (n.after[k] === 1 ? 1 : 0) : ''), z + 0.02, y - 0.012, 0.33, k === K.output ? 0.046 : 0.03, mix(PAPER, FOG, 0.3));
    }
    if (mine) {
      t.add('1.8 V', x0 - 0.03, c.y + 0.425, 0.15, 0.042, PAPER, { align: 1 }); t.add('0 V', x0 - 0.03, c.y - 0.455, 0.15, 0.042, PAPER, { align: 1 });
      t.add('PMOS', x0 - 0.03, c.y + PY - 0.015, 0.06, 0.042, PDIF.map(v => v + 0.25), { align: 1 }); t.add('NMOS', x0 - 0.03, c.y + NY - 0.015, 0.06, 0.042, NDIF.map(v => v + 0.25), { align: 1 });
    }
  }
  b.end(); t.end();
  return movers;
}

/// Little packets of charge cross each channel that is filling or emptying a node right now.
export function animateCharge(b, movers = [], phase, lift) {
  b.begin();
  for (const m of movers) {
    const t = (phase - m.arrive * 0.8) / 0.34;
    if (t < 0 || t > 1.25) continue;
    for (let i = 0; i < 6; i++) { const u = t * 1.6 - i * 0.12; if (u < 0 || u > 1) continue; b.add(m.x0 + (m.x1 - m.x0) * u, m.y + ((i * 0.37) % 1 - 0.5) * m.h * 0.8, 0.062 + lift * 0.3, 0.013, 0.013, 0.013, [1, 0.93, 0.6], { live: 0 }); }
  }
  b.end();
}
