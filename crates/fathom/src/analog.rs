//! Voltages over time inside one cell. Each transistor follows the textbook square-law (SPICE level 1) model.
//! The numbers are typical of a 180 nm process, not taken from any real factory's kit.
use crate::switch::{Cell, GND, VDD, X};

pub const SUPPLY: f64 = 1.8;
pub const VT: f64 = 0.45;
pub const KN: f64 = 170e-6;
pub const KP: f64 = 60e-6;
pub const LAMBDA: f64 = 0.08;
pub const WN: f64 = 0.42; // micrometres
pub const WP: f64 = 0.84;
pub const L: f64 = 0.18;
/// Capacitance to ground, in femtofarads: per transistor gate, per source or drain, and the wire on the output.
pub const C_GATE_N: f64 = 0.65;
pub const C_GATE_P: f64 = 1.3;
pub const C_DIFF_N: f64 = 0.4;
pub const C_DIFF_P: f64 = 0.8;
pub const C_LOAD: f64 = 6.0;
pub const EDGE: f64 = 40.0; // picoseconds for an input to swing

/// Current from `d` to `s` for an NMOS; a PMOS is the same with every voltage mirrored.
pub fn current(pmos: bool, vg: f64, vd: f64, vs: f64) -> f64 {
    if pmos { return -current_n(KP * WP / L, -vg, -vd, -vs); }
    current_n(KN * WN / L, vg, vd, vs)
}
fn current_n(k: f64, vg: f64, vd: f64, vs: f64) -> f64 {
    if vd < vs { return -current_n(k, vg, vs, vd); }
    let (ov, vds) = (vg - vs - VT, vd - vs);
    if ov <= 0.0 { 0.0 } else if vds < ov { k * (ov * vds - vds * vds / 2.0) * (1.0 + LAMBDA * vds) } else { k / 2.0 * ov * ov * (1.0 + LAMBDA * vds) }
}

pub fn capacitance(c: &Cell) -> Vec<f64> {
    let mut cap = vec![0.0; c.nodes.len()];
    for t in &c.tr {
        cap[t.gate] += if t.pmos { C_GATE_P } else { C_GATE_N };
        for n in [t.left, t.right] { cap[n] += if t.pmos { C_DIFF_P } else { C_DIFF_N }; }
    }
    cap[c.output] += C_LOAD;
    cap
}

/// `inputs(t, node)` gives the driven voltages, `t` in picoseconds. Returns `samples` rows of node voltages.
pub fn transient(c: &Cell, start: &[f64], inputs: &dyn Fn(f64, usize) -> Option<f64>, span: f64, samples: usize) -> Vec<Vec<f32>> {
    let cap = capacitance(c);
    let mut v = start.to_vec();
    let dt = 0.05;
    let steps = (span / dt) as usize;
    let every = (steps / (samples - 1)).max(1);
    let mut out = Vec::with_capacity(samples);
    let mut slope = vec![0.0; v.len()];
    let drive = |v: &mut [f64], t: f64| { v[GND] = 0.0; v[VDD] = SUPPLY; for n in 2..v.len() { if let Some(x) = inputs(t, n) { v[n] = x; } } };
    let fixed: Vec<bool> = (0..v.len()).map(|n| n < 2 || inputs(0.0, n).is_some()).collect();
    let rate = |v: &[f64], s: &mut [f64]| {
        s.fill(0.0);
        for t in &c.tr { let i = current(t.pmos, v[t.gate], v[t.left], v[t.right]); s[t.left] -= i; s[t.right] += i; }
        for (n, x) in s.iter_mut().enumerate() { *x = if fixed[n] { 0.0 } else { *x / (cap[n] * 1e-15) * 1e-12 }; } // volts per picosecond
    };
    let mut mid = v.clone();
    for k in 0..=steps {
        let t = k as f64 * dt;
        drive(&mut v, t);
        if k % every == 0 && out.len() < samples { out.push(v.iter().map(|x| *x as f32).collect()); }
        rate(&v, &mut slope);
        for n in 0..v.len() { mid[n] = v[n] + slope[n] * dt / 2.0; }
        drive(&mut mid, t + dt / 2.0);
        rate(&mid, &mut slope);
        for n in 0..v.len() { v[n] += slope[n] * dt; }
    }
    out
}

pub fn ramp(t: f64, at: f64, from: u8, to: u8) -> f64 {
    let k = ((t - at) / EDGE).clamp(0.0, 1.0);
    SUPPLY * (from as f64 + (to as f64 - from as f64) * k)
}

/// The last change of a cell: inputs go from `was` to `now` at 100 ps. For a flip-flop the clock falls first, then rises half way.
pub fn waves(c: &Cell, was: &[u8], now: &[u8], start: &[u8], samples: usize) -> (f64, Vec<Vec<f32>>) {
    let span = if c.ff { 1200.0 } else { 600.0 };
    let v0: Vec<f64> = start.iter().map(|x| if *x == X { 0.0 } else { *x as f64 * SUPPLY }).collect();
    let input = |t: f64, n: usize| -> Option<f64> {
        if let Some(k) = c.inputs.iter().position(|i| *i == n) { return Some(ramp(t, 100.0, was[k], now[k])); }
        if c.clock == Some(n) { return Some(if t < 600.0 { ramp(t, 40.0, 1, 0) } else { ramp(t, 600.0, 0, 1) }); }
        None
    };
    // Let the starting point settle first, so floating nodes and weak levels are honest.
    let before = |_: f64, n: usize| input(0.0, n);
    let s = transient(c, &v0, &before, 300.0, 2);
    let v1: Vec<f64> = s.last().unwrap().iter().map(|x| *x as f64).collect();
    (span, transient(c, &v1, &input, span, samples))
}

/// The same cell and the same inputs as a SPICE file, so another simulator can check us.
pub fn spice(c: &Cell, was: &[u8], now: &[u8], start: &[f32]) -> String {
    use std::fmt::Write;
    let name = |n: usize| if n == GND { "0".to_string() } else { format!("n{n}") };
    let mut s = format!("* {}\nVdd n1 0 {SUPPLY}\n", c.name);
    for (k, n) in c.inputs.iter().enumerate() { let _ = writeln!(s, "V{k} n{n} 0 PWL(0 {} 100p {0} {}p {})", was[k] as f64 * SUPPLY, 100.0 + EDGE, now[k] as f64 * SUPPLY); }
    if let Some(ck) = c.clock { let _ = writeln!(s, "Vck n{ck} 0 PWL(0 {SUPPLY} 40p {SUPPLY} {}p 0 600p 0 {}p {SUPPLY})", 40.0 + EDGE, 600.0 + EDGE); }
    for (k, t) in c.tr.iter().enumerate() { let _ = writeln!(s, "M{k} {} {} {} {} {} L={L}u W={}u", name(t.left), name(t.gate), name(t.right), if t.pmos { "n1" } else { "0" }, if t.pmos { "MP" } else { "MN" }, if t.pmos { WP } else { WN }); }
    for (n, cap) in capacitance(c).iter().enumerate().skip(2) {
        if c.inputs.contains(&n) || c.clock == Some(n) { continue; }
        let _ = writeln!(s, "C{n} n{n} 0 {cap}f\n.ic V(n{n})={}", start[n]);
    }
    // TOX=1 (metre) switches off LTspice's own gate capacitance; ours is lumped above.
    let _ = write!(s, ".model MN NMOS(LEVEL=1 VTO={VT} KP={KN} LAMBDA={LAMBDA} TOX=1 GAMMA=0)\n.model MP PMOS(LEVEL=1 VTO=-{VT} KP={KP} LAMBDA={LAMBDA} TOX=1 GAMMA=0)\n.tran 0 {}p 0 0.2p uic\n.save V(n{})\n.end\n", if c.ff { 1200 } else { 600 }, c.output);
    s
}
