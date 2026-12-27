//! Switch-level transistors. A cell is a list of transistors between named nodes.
//! An NMOS conducts when its gate is 1, a PMOS when its gate is 0. A node is 1 if a chain of
//! conducting transistors links it to VDD, 0 if one links it to GND, and otherwise it keeps its charge.
//! The gate simulator's truth tables are computed here, from the transistors.

pub const CELLS_TXT: &str = include_str!("../../../synth/cells.txt");
pub const GND: usize = 0;
pub const VDD: usize = 1;
pub const X: u8 = 2;

#[derive(Clone, Debug)]
pub struct Transistor { pub pmos: bool, pub gate: usize, pub left: usize, pub right: usize, pub col: usize }

#[derive(Clone, Debug)]
pub struct Cell {
    pub name: String, pub ff: bool, pub inputs: Vec<usize>, pub output: usize, pub function: String,
    pub nodes: Vec<String>, pub clock: Option<usize>, pub cols: usize, pub tr: Vec<Transistor>,
}

pub fn library() -> Vec<Cell> {
    let mut lib: Vec<Cell> = vec![];
    for line in CELLS_TXT.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')) {
        let w: Vec<&str> = line.split_whitespace().collect();
        if w[0] == "cell" || w[0] == "ff" {
            let gt = w.iter().position(|s| *s == ">").unwrap();
            let mut c = Cell { name: w[1].into(), ff: w[0] == "ff", inputs: vec![], output: 0,
                function: line.split_once(" = ").map(|p| p.1.to_string()).unwrap_or_default(),
                nodes: vec!["GND".into(), "VDD".into()], clock: None, cols: 0, tr: vec![] };
            for n in &w[2..gt] { c.nodes.push(n.to_string()); c.inputs.push(c.nodes.len() - 1); }
            c.nodes.push(w[gt + 1].into());
            c.output = c.nodes.len() - 1;
            if c.ff { c.nodes.push("CK".into()); c.clock = Some(c.nodes.len() - 1); }
            lib.push(c);
            continue;
        }
        let c = lib.last_mut().unwrap();
        for (k, side) in line.split('|').enumerate() {
            let n: Vec<usize> = side.split_whitespace().map(|s| c.nodes.iter().position(|x| x == s).unwrap_or_else(|| {
                c.nodes.push(s.into());
                c.nodes.len() - 1
            })).collect();
            c.tr.push(Transistor { pmos: k == 0, gate: n[0], left: n[1], right: n[2], col: c.cols });
        }
        c.cols += 1;
    }
    lib
}

impl Transistor {
    pub fn on(&self, v: &[u8]) -> bool { v[self.gate] == if self.pmos { 0 } else { 1 } }
}

impl Cell {
    /// Settle every internal node for the values already on the inputs. Returns false if VDD and GND end up joined.
    pub fn settle(&self, v: &mut [u8]) -> bool {
        v[GND] = 0;
        v[VDD] = 1;
        let mut clean = true;
        for _ in 0..40 {
            let (hi, lo) = (self.reach(v, VDD), self.reach(v, GND));
            clean = hi & lo == 0;
            let mut changed = false;
            for n in 2..self.nodes.len() {
                if self.inputs.contains(&n) || self.clock == Some(n) { continue; }
                let new = match (hi >> n & 1, lo >> n & 1) { (1, 0) => 1, (0, 1) => 0, _ => v[n] };
                changed |= new != v[n];
                v[n] = new;
            }
            if !changed { break; }
        }
        clean
    }
    /// Every node joined to `from` through conducting transistors, as a bit set.
    pub fn reach(&self, v: &[u8], from: usize) -> u32 {
        // The opposite supply rail can be reached but is never a way through.
        let through = !(1u32 << (from ^ 1));
        let mut set = 1u32 << from;
        loop {
            let before = set;
            for t in &self.tr {
                if t.on(v) && set & through & (1 << t.left | 1 << t.right) != 0 { set |= 1 << t.left | 1 << t.right; }
            }
            if set == before { return set; }
        }
    }
    pub fn fresh(&self) -> Vec<u8> { vec![X; self.nodes.len()] }

    /// The truth table that these transistors implement, one bit per input combination.
    pub fn truth(&self) -> Result<u16, String> {
        let mut t = 0u16;
        for k in 0..1u16 << self.inputs.len() {
            let mut v = self.fresh();
            for (b, n) in self.inputs.iter().enumerate() { v[*n] = (k >> b & 1) as u8; }
            let ok = self.settle(&mut v);
            if !ok || v[self.output] == X { return Err(format!("{} input {k:b}: output not driven cleanly", self.name)); }
            t |= (v[self.output] as u16) << k;
        }
        Ok(t)
    }

    /// Run one full clock (low, then high) and return the nodes in both halves.
    pub fn clock_cycle(&self, start: &[u8], ins: &[u8]) -> (Vec<u8>, Vec<u8>, bool) {
        let ck = self.clock.unwrap();
        let mut v = start.to_vec();
        for (n, b) in self.inputs.iter().zip(ins) { v[*n] = *b; }
        v[ck] = 0;
        let a = self.settle(&mut v);
        let low = v.clone();
        v[ck] = 1;
        let b = self.settle(&mut v);
        (low, v, a && b)
    }
    /// A flip-flop already holding `q`, clock high.
    pub fn holding(&self, q: u8) -> Vec<u8> {
        let ins: Vec<u8> = self.inputs.iter().enumerate().map(|(i, _)| if i == 0 { q } else { 1 }).collect();
        self.clock_cycle(&self.fresh(), &ins).1
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn eval(f: &str, names: &[(String, bool)]) -> bool {
        // tiny evaluator for the function text: ! & | ^ and brackets
        fn expr(s: &[u8], p: &mut usize, n: &[(String, bool)], lvl: u8) -> bool {
            let mut a = if lvl == 3 {
                match s[*p] {
                    b'!' => { *p += 1; return !expr(s, p, n, 3); }
                    b'(' => { *p += 1; let r = expr(s, p, n, 0); *p += 1; return r; }
                    c => { *p += 1; return n.iter().find(|x| x.0.as_bytes() == [c]).unwrap().1; }
                }
            } else { expr(s, p, n, lvl + 1) };
            let op = [b'|', b'^', b'&'][lvl as usize];
            while *p < s.len() && s[*p] == op { *p += 1; let b = expr(s, p, n, lvl + 1); a = match op { b'|' => a | b, b'^' => a ^ b, _ => a & b }; }
            a
        }
        expr(f.replace(' ', "").as_bytes(), &mut 0, names, 0)
    }

    #[test]
    fn transistors_match_the_function_given_to_synthesis() {
        for c in library().iter().filter(|c| !c.ff) {
            let t = c.truth().unwrap();
            for k in 0..1u16 << c.inputs.len() {
                let names: Vec<_> = c.inputs.iter().enumerate().map(|(b, n)| (c.nodes[*n].clone(), k >> b & 1 == 1)).collect();
                assert_eq!(t >> k & 1 == 1, eval(&c.function, &names), "{} {k:b}", c.name);
            }
        }
    }

    #[test]
    fn flip_flops_only_change_on_the_rising_edge() {
        for c in library().iter().filter(|c| c.ff) {
            for q in 0..2u8 { for d in 0..2u8 { for e in 0..2u8 {
                let has_e = c.inputs.len() == 2;
                let start = c.holding(q);
                assert_eq!(start[c.output], q);
                // inputs change while the clock is high: nothing may happen
                let mut v = start.clone();
                v[c.inputs[0]] = d;
                if has_e { v[c.inputs[1]] = e; }
                assert!(c.settle(&mut v));
                assert_eq!(v[c.output], q);
                let (low, high, ok) = c.clock_cycle(&v, &[d, e][..c.inputs.len()]);
                assert!(ok);
                assert_eq!(low[c.output], q);
                assert_eq!(high[c.output], if !has_e || e == 1 { d } else { q }, "{} q{q} d{d} e{e}", c.name);
            } } }
        }
    }
}
