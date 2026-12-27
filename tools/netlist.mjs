// Yosys JSON -> chip.bin (for the gate simulator) and layout.bin + chip.json (for the 3D view).
// Also places every cell: a floorplan in pipeline order, then a force-directed placement in rows.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCells } from './cells.mjs';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = JSON.parse(fs.readFileSync(path.join(root, 'build/plumb.json'), 'utf8')).modules.plumb;
const lib = parseCells();
const kindOf = Object.fromEntries(lib.map((c, i) => [c.name, i]));

// ---- nets: 0 is GND, 1 is VDD
const ids = new Map([['0', 0], ['1', 1], ['x', 0]]);
const net = b => { const k = String(b).length === 1 && typeof b === 'string' ? b : 'n' + b; if (!ids.has(k)) ids.set(k, ids.size - 1); return ids.get(k); };
const cells = [];
for (const [name, c] of Object.entries(mod.cells)) {
  const kind = kindOf[c.type];
  if (kind === undefined) throw new Error('unknown cell ' + c.type);
  const l = lib[kind];
  const ins = l.ins.map(p => net(c.connections[p][0]));
  if (l.ff && ins.length === 1) ins.push(1);
  while (ins.length < 4) ins.push(0);
  const m = name.match(/^(?:\$flatten)?\\?(u_\w+)/);
  cells.push({ name, kind, ff: l.ff, ins, nin: l.ins.length, out: net(c.connections[l.out][0]), block: m ? m[1].slice(2) : 'control' });
}
const clk = net(mod.ports.clk.bits[0]);

// ---- evaluation order and logic depth
const driver = new Map(cells.map(c => [c.out, c]));
const comb = cells.filter(c => !c.ff), ffs = cells.filter(c => c.ff);
for (const c of comb) c.level = -1;
const visit = start => {
  const stack = [[start, 0]];
  start.level = -2;
  while (stack.length) {
    const top = stack.at(-1);
    if (top[1] < top[0].nin) {
      const d = driver.get(top[0].ins[top[1]++]);
      if (!d || d.ff) continue;
      if (d.level === -2) throw new Error('combinational loop at ' + d.name);
      if (d.level === -1) { d.level = -2; stack.push([d, 0]); }
    } else {
      const c = top[0];
      c.level = 1 + Math.max(0, ...c.ins.slice(0, c.nin).map(i => driver.get(i)).filter(d => d && !d.ff).map(d => d.level));
      stack.pop();
    }
  }
};
for (const c of comb) if (c.level === -1) visit(c);
comb.sort((a, b) => a.level - b.level);
for (const c of ffs) c.level = 0;
const all = [...comb, ...ffs];

// ---- names
const names = new Array(ids.size).fill('');
const rank = n => (n.startsWith('$') ? 1000 : 0) + (n.includes('.') ? 0 : 10) + n.length / 100;
for (const [n, o] of Object.entries(mod.netnames)) o.bits.forEach((b, i) => {
  if (typeof b !== 'number') return;
  const full = o.bits.length > 1 ? `${n}[${i + (o.offset || 0)}]` : n, k = net(b);
  if (!n.startsWith('$') && (!names[k] || rank(full) < rank(names[k]))) names[k] = full;
});
const regList = [];
const src = fs.readFileSync(path.join(root, 'crates/fathom/src/fast.rs'), 'utf8');
for (const m of src.matchAll(/(\w+): (\d+), "(u_[\w.]+)";/g)) regList.push([m[3], +m[2]]);
for (let i = 1; i < 32; i++) regList.push([`u_regfile.x[${i}].r`, 32]);
const regs = regList.map(([n, w]) => {
  const o = mod.netnames[n];
  if (!o || o.bits.length !== w) throw new Error(`register ${n} not found with ${w} bits`);
  return o.bits.map((b, i) => { const k = net(b); if (k > 1) names[k] = w > 1 ? `${n}[${i}]` : n; return k; });
});
const portNames = ['rst', 'imem_rdata', 'dmem_rdata', 'buttons', 'key_strobe', 'key_code', 'frame_tick',
  'imem_addr', 'dmem_en', 'dmem_addr', 'dmem_wdata', 'dmem_wstrb', 'video_page', 'wb_valid', 'wb_wen', 'wb_pc', 'wb_rd', 'wb_data'];
const ports = portNames.map(p => mod.ports[p].bits.map(net));

const out = [0x4654, ids.size, comb.length, ffs.length, ports.length, regs.length];
if (ids.size > 65535) throw new Error('too many nets');
for (const c of all) out.push(c.kind, ...c.ins, c.out);
for (const l of [...ports, ...regs]) out.push(l.length, ...l);
fs.writeFileSync(path.join(root, 'web/public/chip.bin'), Buffer.from(new Uint16Array(out).buffer));

// ---- placement. One unit = one cell row. Columns of transistors sit PITCH apart.
const PITCH = 0.14, FILL = 0.86, GAP = 2.6, VGAP = 1.6;
for (const c of all) c.w = (lib[c.kind].cols.length + 1) * PITCH;
const plan = [['fetch'], ['if_id'], ['decoder', 'hazard'], ['id_ex'], ['forward', 'alu', 'branch'],
  ['control', 'store_align', 'csr'], ['ex_mem'], ['load_align', 'io'], ['mem_wb']];
const TOP = 42;
const blocks = [];
const area = b => all.filter(c => c.block === b).reduce((s, c) => s + c.w, 0) / FILL;
let X0 = 0;
for (const col of plan) {
  const areas = col.map(area), total = areas.reduce((a, b) => a + b);
  const usable = TOP - VGAP * (col.length - 1);
  const rows = areas.map(a => Math.max(3, Math.round(a / total * usable)));
  rows[areas.indexOf(Math.max(...areas))] += Math.floor(usable) - rows.reduce((a, b) => a + b);
  const w = Math.max(...areas.map((a, i) => a / rows[i])) + 0.6;
  let y = 0;
  col.forEach((b, i) => { blocks.push({ name: b, x: X0, y, w, h: rows[i] }); y += rows[i] + VGAP; });
  X0 += w + GAP;
}
{ const w = X0 - GAP; blocks.push({ name: 'regfile', x: 0, y: TOP + 5, w, h: Math.ceil(area('regfile') / w) }); }
const HEIGHT = Math.max(...blocks.map(b => b.y + b.h));
const known = new Set(blocks.map(b => b.name));
for (const c of all) if (!known.has(c.block)) throw new Error('block without a place: ' + c.block);
const byName = Object.fromEntries(blocks.map(b => [b.name, b]));

const pins = new Map();
all.forEach((c, i) => { for (const n of [...c.ins.slice(0, c.nin), c.out]) if (n > 1) (pins.get(n) || pins.set(n, []).get(n)).push(i); });
let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
for (const c of all) { const b = byName[c.block]; c.x = b.x + rnd() * b.w; c.y = b.y + rnd() * b.h; }
const legalise = () => {
  for (const b of blocks) {
    const mine = all.filter(c => c.block === b.name).sort((p, q) => p.y - q.y);
    const total = mine.reduce((s, c) => s + c.w, 0), perRow = total / b.h;
    let r = 0, used = 0, row = [];
    const flush = () => {
      row.sort((p, q) => p.x - q.x);
      const sum = row.reduce((s, c) => s + c.w, 0), space = Math.max(0, (b.w - sum) / (row.length + 1));
      let x = b.x + space;
      for (const c of row) { c.x = x + c.w / 2; c.y = b.y + r + 0.5; c.row = r; x += c.w + space; }
      row = [];
    };
    for (const c of mine) {
      if (used + c.w / 2 > perRow * (r + 1) && r < b.h - 1) { flush(); r++; }
      row.push(c); used += c.w;
    }
    flush();
  }
};
const wirelength = () => { let s = 0; for (const p of pins.values()) if (p.length < 60) { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const i of p) { const q = all[i]; a = Math.min(a, q.x); b = Math.max(b, q.x); c = Math.min(c, q.y); d = Math.max(d, q.y); } s += b - a + d - c; } return s; };
legalise();
const before = wirelength();
for (let it = 0; it < 160; it++) {
  const pull = 0.85 * (1 - it / 200);
  const cx = new Map();
  for (const [n, p] of pins) { let x = 0, y = 0; for (const i of p) { x += all[i].x; y += all[i].y; } cx.set(n, [x / p.length, y / p.length, 1 / Math.max(1, p.length - 1)]); }
  for (const c of all) {
    let x = 0, y = 0, w = 0;
    for (const n of [...c.ins.slice(0, c.nin), c.out]) if (n > 1) { const q = cx.get(n); x += q[0] * q[2]; y += q[1] * q[2]; w += q[2]; }
    if (w) { c.tx = c.x + (x / w - c.x) * pull + (rnd() - 0.5) * 3 * (1 - it / 160); c.ty = c.y + (y / w - c.y) * pull + (rnd() - 0.5) * 3 * (1 - it / 160); } else { c.tx = c.x; c.ty = c.y; }
  }
  // Rank within the block spreads the cells back out while keeping their relative order.
  for (const b of blocks) {
    const mine = all.filter(c => c.block === b.name);
    mine.sort((p, q) => p.tx - q.tx).forEach((c, i) => { c.x = c.tx * 0.5 + 0.5 * (b.x + (i + 0.5) / mine.length * b.w); });
    mine.sort((p, q) => p.ty - q.ty).forEach((c, i) => { c.y = c.ty * 0.3 + 0.7 * (b.y + (i + 0.5) / mine.length * b.h); });
  }
  legalise();
}
const after = wirelength();
for (const b of blocks) {
  const mine = all.filter(c => c.block === b.name);
  b.cells = mine.length;
  b.transistors = mine.reduce((s, c) => s + lib[c.kind].cols.length * 2, 0);
}
fs.writeFileSync(path.join(root, 'web/public/layout.bin'), Buffer.from(new Float32Array(all.flatMap(c => [c.x, c.y])).buffer));
const count = {};
for (const c of all) count[lib[c.kind].name] = (count[lib[c.kind].name] || 0) + 1;
const meta = {
  width: X0 - GAP, height: HEIGHT, pitch: PITCH, cells: all.length, comb: comb.length, flipflops: ffs.length,
  transistors: blocks.reduce((s, b) => s + b.transistors, 0), depth: Math.max(...comb.map(c => c.level)), clk, count, blocks,
  ports: Object.fromEntries(portNames.map((p, i) => [p, ports[i]])), regs: Object.fromEntries(regList.map(([n], i) => [n, regs[i]])),
  levels: all.map(c => c.level), cellBlock: all.map(c => blocks.findIndex(b => b.name === c.block)), names,
};
fs.writeFileSync(path.join(root, 'web/public/chip.json'), JSON.stringify(meta));
console.log(`${all.length} cells (${ffs.length} flip-flops), ${meta.transistors} transistors, depth ${meta.depth}, ${meta.width.toFixed(0)} x ${HEIGHT}, wire ${before.toFixed(0)} -> ${after.toFixed(0)}`);
for (const b of blocks) console.log(b.name.padEnd(12), b.cells, b.transistors, b.x.toFixed(1), b.w.toFixed(1), b.y, b.h);
