//! The page talks to the machine through these plain functions. Text and arrays go through `OUT`.
#![allow(static_mut_refs)] // one page, one thread
use fathom::{analog, asm, disasm, fast::NREGS, gates::Netlist, machine::Machine, sea, switch, world::*};

struct State { m: Machine, out: Vec<u8>, rgba: Vec<u8>, regs: Vec<u32>, floats: Vec<f32>, next: Vec<u8>, symbols: Vec<(String, u32)>, next_symbols: Vec<(String, u32)> }
static mut S: Option<State> = None;
fn s() -> &'static mut State {
    unsafe { S.get_or_insert_with(|| State { m: Machine::new(&[]), out: vec![], rgba: vec![0; 320 * 240 * 4], regs: vec![0; NREGS + 16], floats: vec![], next: vec![], symbols: vec![], next_symbols: vec![] }) }
}
fn text(t: String) -> u32 { s().out = t.into_bytes(); s().out.len() as u32 }

#[no_mangle] pub extern "C" fn alloc(n: usize) -> *mut u8 { let mut v = Vec::<u8>::with_capacity(n); let p = v.as_mut_ptr(); std::mem::forget(v); p }
/// # Safety
/// `p` and `n` must come from `alloc`.
#[no_mangle] pub unsafe extern "C" fn release(p: *mut u8, n: usize) { drop(Vec::from_raw_parts(p, 0, n)); }
#[no_mangle] pub extern "C" fn out_ptr() -> *const u8 { s().out.as_ptr() }

/// # Safety
/// `p` must point at `n` readable bytes.
#[no_mangle] pub unsafe extern "C" fn load_chip(p: *const u8, n: usize) -> u32 {
    match Netlist::parse(std::slice::from_raw_parts(p, n)) { Ok(c) => { s().m.net = Some(c); 0 } Err(e) => text(e) }
}

fn esc(t: &str) -> String {
    let mut o = String::with_capacity(t.len() + 8);
    for c in t.chars() { match c { '"' => o += "\\\"", '\\' => o += "\\\\", '\n' => o += "\\n", '\t' => o += "\\t", c if (c as u32) < 32 => {} c => o.push(c) } }
    o
}
fn list<T>(v: impl IntoIterator<Item = T>, f: impl Fn(T) -> String) -> String { format!("[{}]", v.into_iter().map(f).collect::<Vec<_>>().join(",")) }

/// Compile Sea (kind 0) or assembly (kind 1). The result is JSON; a good program waits for `boot`.
/// # Safety
/// `p` must point at `n` readable bytes.
#[no_mangle] pub unsafe extern "C" fn compile(p: *const u8, n: usize, kind: u32) -> u32 {
    let src = String::from_utf8_lossy(std::slice::from_raw_parts(p, n)).into_owned();
    let (program, asm_text, debug) = if kind == 0 {
        match sea::compile(&src) {
            Ok(c) => (c.program, c.asm, c.debug),
            Err(e) => return text(format!("{{\"ok\":false,\"errors\":{}}}", list(e, |e| format!("{{\"file\":{},\"line\":{},\"msg\":\"{}\"}}", e.pos >> 24, e.pos & 0xff_ffff, esc(&e.msg))))),
        }
    } else {
        match asm::assemble(&src) {
            Ok(p) => (p, src, String::new()),
            Err(e) => return text(format!("{{\"ok\":false,\"errors\":{}}}", list(e, |e| format!("{{\"file\":0,\"line\":{},\"msg\":\"{}\"}}", e.line, esc(&e.msg))))),
        }
    };
    let st = s();
    st.next = program.image.clone();
    st.next_symbols = program.symbols.clone();
    text(format!("{{\"ok\":true,\"bytes\":{},\"text\":{},\"lines\":{},\"symbols\":{},\"asm\":\"{}\",\"debug\":\"{}\"}}", program.image.len(), program.text_len,
        list(&program.lines, |l| format!("[{},{}]", l.0, l.1)), list(&program.symbols, |l| format!("[\"{}\",{}]", esc(&l.0), l.1)), esc(&asm_text), esc(&debug)))
}
#[no_mangle] pub extern "C" fn boot() {
    let st = s();
    let net = st.m.net.take();
    st.m = Machine::new(&st.next);
    st.m.net = net;
    st.symbols = st.next_symbols.clone();
}
#[no_mangle] pub extern "C" fn library_source() -> u32 { text(sea::LIB.to_string()) }

#[no_mangle] pub extern "C" fn run(n: u32) -> u32 { s().m.run(n) }
#[no_mangle] pub extern "C" fn step_cycle() { s().m.cycle() }
#[no_mangle] pub extern "C" fn step_instruction() { s().m.step_instruction() }
#[no_mangle] pub extern "C" fn step_line() { s().m.step_line() }
#[no_mangle] pub extern "C" fn back_line() { s().m.back_line() }
/// The instruction at `a` comes from this line of the reader's own code.
#[no_mangle] pub extern "C" fn set_line(a: u32, line: u32) { let v = &mut s().m.lines; let k = (a >> 2) as usize; if v.len() <= k { v.resize(k + 1, 0); } v[k] = line; }
#[no_mangle] pub extern "C" fn user_pc() -> u32 { s().m.world.user_pc }
#[no_mangle] pub extern "C" fn back_instruction() { s().m.back_instruction() }
#[no_mangle] pub extern "C" fn seek(c: f64) { s().m.seek(c.max(0.0) as u64) }
#[no_mangle] pub extern "C" fn use_gates(on: u32) { s().m.use_gates(on != 0) }
#[no_mangle] pub extern "C" fn set_buttons(b: u32) { s().m.set_buttons(b as u16) }
#[no_mangle] pub extern "C" fn type_key(k: u32) { s().m.type_key(k as u8) }
#[no_mangle] pub extern "C" fn set_break(a: u32, on: u32) { if on != 0 { s().m.breaks.insert(a); } else { s().m.breaks.remove(&a); } }
#[no_mangle] pub extern "C" fn clear_breaks() { s().m.breaks.clear() }
#[no_mangle] pub extern "C" fn set_watch(a: i32) { s().m.watch = (a >= 0).then_some(a as u32) }

#[no_mangle] pub extern "C" fn picture() -> *const u8 { let st = s(); st.m.world.render(&mut st.rgba); st.rgba.as_ptr() }
/// All registers in `REGS` order, x1..x31, then the pins and a few facts about the run.
#[no_mangle] pub extern "C" fn state() -> *const u32 {
    let st = s();
    for i in 0..NREGS { st.regs[i] = st.m.core.get(i); }
    let (o, w) = (&st.m.last, &st.m.world);
    let extra = [w.irdata, w.drdata, o.iaddr, o.den as u32, o.daddr, o.wdata, o.wstrb as u32, w.exit.is_some() as u32, w.exit.unwrap_or(0), st.m.hit as u32, st.m.gates.is_some() as u32,
        st.m.mismatch.is_some() as u32, w.buttons as u32, w.shown_page as u32, w.console.len() as u32, w.vcount];
    st.regs[NREGS..].copy_from_slice(&extra);
    st.regs.as_ptr()
}
#[no_mangle] pub extern "C" fn register_names() -> u32 { text(list(0..NREGS, |i| format!("\"{}\"", fathom::fast::reg_name(i).0))) }
#[no_mangle] pub extern "C" fn cycle_count() -> f64 { s().m.world.cycle as f64 }
#[no_mangle] pub extern "C" fn retired() -> f64 { s().m.world.retired as f64 }
#[no_mangle] pub extern "C" fn checked() -> f64 { s().m.checked as f64 }
#[no_mangle] pub extern "C" fn mismatch() -> u32 { text(s().m.mismatch.clone().unwrap_or_default()) }
#[no_mangle] pub extern "C" fn console() -> u32 { text(String::from_utf8_lossy(&s().m.world.console).into_owned()) }
#[no_mangle] pub extern "C" fn read32(a: u32) -> u32 { s().m.world.read(a) }
#[no_mangle] pub extern "C" fn ram() -> *const u32 { s().m.world.ram.as_ptr() }
#[no_mangle] pub extern "C" fn heat() -> *mut u32 { s().m.heat.as_mut_ptr() }
#[no_mangle] pub extern "C" fn heat_clear() { s().m.heat.fill(0) }
/// Who last wrote the pixel now showing at x, y (see `World::writer`).
#[no_mangle] pub extern "C" fn pixel_writer(x: u32, y: u32) -> u32 {
    let w = &s().m.world;
    w.writer[(if w.shown_page { PAGE_WORDS } else { 0 }) + ((y.min(239) * 320 + x.min(319)) / 4) as usize]
}
#[no_mangle] pub extern "C" fn disassemble(a: u32, word: u32) -> u32 {
    let sy = &s().symbols;
    text(disasm::disasm(word, a, &|t| match sy.binary_search_by(|p| p.1.cmp(&t)) { Ok(k) => sy[k].0.clone(), Err(0) => format!("0x{t:x}"), Err(k) => format!("{}+{}", sy[k - 1].0, t - sy[k - 1].1) }))
}

// ---- gates and transistors
#[no_mangle] pub extern "C" fn nets() -> *const u8 { s().m.gates.as_ref().map_or(std::ptr::null(), |g| g.v.as_ptr()) }
#[no_mangle] pub extern "C" fn nets_before() -> *const u8 { s().m.gates.as_ref().map_or(std::ptr::null(), |g| g.prev.as_ptr()) }
#[no_mangle] pub extern "C" fn cell_library() -> u32 {
    let Some(n) = &s().m.net else { return text("[]".into()) };
    text(list(&n.lib, |c| format!("{{\"name\":\"{}\",\"ff\":{},\"fn\":\"{}\",\"inputs\":{:?},\"output\":{},\"clock\":{},\"cols\":{},\"nodes\":{},\"tr\":{}}}", c.name, c.ff, esc(&c.function), c.inputs, c.output, c.clock.map_or(-1, |k| k as i32), c.cols,
        list(&c.nodes, |n| format!("\"{n}\"")), list(&c.tr, |t| format!("[{},{},{},{},{}]", t.pmos as u8, t.gate, t.left, t.right, t.col)))))
}
struct Seen { was: Vec<u8>, now: Vec<u8>, start: Vec<u8>, end: Vec<u8>, low: Vec<u8> }
/// Work out every node inside one cell, from the wires around it in this cycle and the one before.
fn look(i: usize) -> Option<(&'static switch::Cell, Seen)> {
    let st = s();
    let (n, g) = (st.m.net.as_ref()?, st.m.gates.as_ref()?);
    let r = n.cells.get(i)?;
    let c = &n.lib[r.kind as usize];
    let pick = |v: &[u8]| (0..c.inputs.len()).map(|k| v[r.ins[k] as usize]).collect::<Vec<u8>>();
    let (was, now) = (pick(&g.prev), pick(&g.v));
    if c.ff {
        // The last clock: D and E were the old wires, and the edge made the present output.
        let start = c.holding(g.prev[r.out as usize]);
        let (low, high, _) = c.clock_cycle(&start, &was);
        return Some((c, Seen { was: was.clone(), now: was, start, end: high, low }));
    }
    let mut a = c.fresh();
    for (k, b) in c.inputs.iter().zip(&was) { a[*k] = *b; }
    c.settle(&mut a);
    let mut b = a.clone();
    for (k, x) in c.inputs.iter().zip(&now) { b[*k] = *x; }
    c.settle(&mut b);
    Some((c, Seen { was, now, start: a, low: b.clone(), end: b }))
}
/// Node values of cell `i`: before, after, and (flip-flops) in the clock-low half.
#[no_mangle] pub extern "C" fn cell_nodes(i: u32) -> u32 {
    let Some((_, v)) = look(i as usize) else { return 0 };
    let n = v.end.len();
    s().out = [v.start, v.end, v.low].concat();
    n as u32
}
/// Voltages inside cell `i` over its last change. Returns how many nodes; `samples` rows follow in `floats`.
#[no_mangle] pub extern "C" fn cell_waves(i: u32, samples: u32) -> u32 {
    let Some((c, v)) = look(i as usize) else { return 0 };
    let (_, w) = analog::waves(c, &v.was, &v.now, &v.start, samples as usize);
    s().floats = w.concat();
    c.nodes.len() as u32
}
#[no_mangle] pub extern "C" fn floats() -> *const f32 { s().floats.as_ptr() }
