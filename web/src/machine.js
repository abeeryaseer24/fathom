// A thin wrapper around the WebAssembly machine.
const dec = new TextDecoder(), enc = new TextEncoder();
export const CLOCK = 12_500_000;
export const ABI = ['zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2', 's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6'];

export async function loadMachine() {
  const get = async f => { const r = await fetch(f); if (!r.ok) throw new Error(`${f} did not load (${r.status})`); return r; };
  const [wasm, chipBin, chip, layout] = await Promise.all([
    get('./fathom.wasm').then(r => r.arrayBuffer()), get('./chip.bin').then(r => r.arrayBuffer()), get('./chip.json').then(r => r.json()), get('./layout.bin').then(r => r.arrayBuffer())]);
  const { instance } = await WebAssembly.instantiate(wasm, {});
  const x = instance.exports;
  const mem = () => x.memory.buffer;
  const out = n => dec.decode(new Uint8Array(mem(), x.out_ptr(), n).slice());
  const send = (bytes, f) => { const p = x.alloc(bytes.length); new Uint8Array(mem(), p, bytes.length).set(bytes); const r = f(p, bytes.length); x.release(p, bytes.length); return r; };
  const bad = send(new Uint8Array(chipBin), (p, n) => x.load_chip(p, n));
  if (bad) throw new Error(out(bad));

  const names = JSON.parse(out(x.register_names()));
  const at = Object.fromEntries(names.map((n, i) => [n.replace(/^u_\w+?\.(?!x\[)/, ''), i]));
  const N = names.length;
  const M = {
    x, chip, layout: new Float32Array(layout), cells: null, kinds: JSON.parse(out(x.cell_library())), library: out(x.library_source()).split('\n'),
    program: null, name: '', source: '', kind: 0,
    s: new Uint32Array(N + 16),
    compile(src, kind = 0) { return JSON.parse(out(send(enc.encode(src), (p, n) => x.compile(p, n, kind)))); },
    boot(program, source, name, kind = 0) {
      x.boot();
      Object.assign(M, { program, source: source.split('\n'), name, kind });
      M.lineAt = new Map(program.lines);
      M.funcs = program.symbols.filter(s => s[1] < program.text && !/^(\.|\d|fb_|fw_|udm_)/.test(s[0]));
      for (const [a, p] of program.lines) if (p >>> 24 === 0 && !M.inHelper(a) && a < program.text) x.set_line(a, p);
      M.refresh();
    },
    refresh() { M.s.set(new Uint32Array(mem(), x.state(), N + 16)); return M.s; },
    reg: n => M.s[at[n]], x_: i => i ? M.s[N - 31 + i - 1] : 0,
    pin: k => M.s[N + k],
    get exited() { return M.pin(7) ? M.pin(8) : null; },
    get hit() { return M.pin(9); }, get gatesOn() { return M.pin(10); },
    picture: () => new Uint8Array(mem(), x.picture(), 320 * 240 * 4),
    nets: () => new Uint8Array(mem(), x.nets(), chip.names.length), netsBefore: () => new Uint8Array(mem(), x.nets_before(), chip.names.length),
    heat: () => new Uint32Array(mem(), x.heat(), 32768),
    ram: () => new Uint32Array(mem(), x.ram(), 32768),
    word: a => x.read32(a) >>> 0,
    asm: (a, w = M.word(a)) => out(x.disassemble(a, w)),
    console: () => out(x.console()), mismatch: () => out(x.mismatch()),
    cellNodes(i) { const n = x.cell_nodes(i); const b = new Uint8Array(mem(), x.out_ptr(), 3 * n).slice(); return { before: b.subarray(0, n), after: b.subarray(n, 2 * n), low: b.subarray(2 * n) }; },
    cellWaves(i, samples) { const n = x.cell_waves(i, samples); return { nodes: n, v: new Float32Array(mem(), x.floats(), n * samples).slice() }; },
    /// Source position for an address: { file, line } with file 0 = your program, 1 = the library.
    pos(a) { const p = M.lineAt?.get(a); if (!p || p >>> 24 === 2) return null; const file = p >>> 24, line = p & 0xffffff; return M.kind === 0 && file === 0 && line > M.source.length ? null : { file, line }; },
    /// Prefer the line of the reader's own program over library or assembly helpers.
    owner(pc, user) { const a = M.inHelper(pc) ? null : M.pos(pc); return a?.file === 0 ? a : (user && M.pos(user)) || a; },
    inHelper(a) { return M.kind === 0 && M.helperStart !== undefined && a >= M.helperStart; },
    func(a) { let r = null; for (const f of M.funcs) if (f[1] <= a) r = f[0]; else break; return r; },
    writer(px, py) { const v = x.pixel_writer(px, py) >>> 0; return { pc: (v & 0xffff) << 2, user: (v >>> 16) << 2 }; },
  };
  // cells, as the netlist file lists them
  const u = new Uint16Array(chipBin), nc = u[2] + u[3];
  M.cells = Array.from({ length: nc }, (_, i) => { const o = 6 + 6 * i; return { i, kind: u[o], ins: [u[o + 1], u[o + 2], u[o + 3], u[o + 4]], out: u[o + 5], x: M.layout[2 * i], y: -M.layout[2 * i + 1], block: chip.cellBlock[i], level: chip.levels[i] }; });
  M.driver = new Map(M.cells.map(c => [c.out, c]));
  M.sinks = new Map();
  for (const c of M.cells) M.kinds[c.kind].inputs.forEach((_, k) => { const n = c.ins[k]; if (n > 1) (M.sinks.get(n) || M.sinks.set(n, []).get(n)).push([c, k]); });
  M.netId = new Map(chip.names.map((n, i) => [n, i]).filter(p => p[0]));
  const boot0 = M.boot;
  M.boot = (p, ...r) => { M.helperStart = p.symbols.find(s => s[0] === '__mul')?.[1]; boot0(p, ...r); };
  return M;
}
