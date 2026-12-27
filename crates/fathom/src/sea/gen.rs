//! The typed tree -> assembly text.
//! Busy local variables live in registers for their whole scope; expressions use t0-t6 as scratch.
use super::parse::*;
use super::{Error, Res};
use crate::disasm::ABI;
use std::collections::{HashMap, HashSet};
use std::fmt::Write;

type R = u32;
const TEMPS: [R; 7] = [5, 6, 7, 28, 29, 30, 31];
const SAVED: [R; 12] = [9, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 8];
const A0: R = 10;
const SP: R = 2;
const GP: R = 3;

struct Addr { base: R, off: String }
enum Place { Reg(R), Stack(u32) }

struct Gen {
    out: Vec<String>,
    used: [bool; 7],
    small: HashSet<String>,
    sizes: HashMap<String, u32>,

    places: Vec<Place>,
    leaf: bool,
    label: u32,
    exits: Vec<(String, String)>, // break and continue targets
    ret: String,
    loc: u32,
    spill: bool,
    held: usize,
    held_max: usize,
}

pub fn generate(u: Unit) -> Res<(String, String)> {
    let size = |t: &Ty| -> u32 { fn s(t: &Ty, st: &[Struct]) -> u32 { match t { Ty::Void | Ty::Char => 1, Ty::Short => 2, Ty::Arr(e, n) => s(e, st) * n, Ty::Struct(k) => st[*k].size, _ => 4 } } s(t, &u.structs) };
    // Keep only what `main` can reach.
    let by: HashMap<&str, &Func> = u.funcs.iter().map(|f| (f.name.as_str(), f)).collect();
    let mut keep: HashSet<&str> = HashSet::new();
    let mut todo = vec!["main", "startup"];
    while let Some(n) = todo.pop() { if let Some(f) = by.get(n) { if keep.insert(n) { todo.extend(f.calls.iter().map(|s| s.as_str())); } } }
    let mut text = String::from("    .text\n_start:\n    li sp, 0x20000\n    la gp, __gp\n    la t0, __crash\n    csrw mtvec, t0\n    call startup\n    call main\n    li t0, 0x20000000\n    li a0, 1\n    sw a0, 28(t0)\nhalt:\n    j halt\n");
    let mut debug = String::new();
    let mut small = HashSet::new();
    let mut total = 0;
    for g in &u.globals { if g.size <= 4 && !g.name.starts_with('.') && total + 4 <= 4000 { total += 4; small.insert(g.name.clone()); } }
    let sizes: HashMap<String, u32> = u.globals.iter().map(|g| (g.name.clone(), g.size)).collect();
    let mut label = 0;
    for f in u.funcs.iter().filter(|f| keep.contains(f.name.as_str())) {
        let mut g = Gen { out: vec![], used: [false; 7], small: small.clone(), sizes: sizes.clone(), places: vec![], leaf: true, label, exits: vec![], ret: format!(".Lret_{}", f.name), loc: 0, spill: false, held: 0, held_max: 0 };
        g.leaf = !has_call_s(&f.body);
        // Hand registers to the most used variables whose lifetimes do not overlap.
        let mut order: Vec<usize> = (0..f.locals.len()).filter(|k| !f.locals[*k].in_memory).collect();
        order.sort_by(|a, b| f.locals[*b].weight.total_cmp(&f.locals[*a].weight).then(a.cmp(b)));
        let mut got: Vec<Option<R>> = vec![None; f.locals.len()];
        if g.leaf { for k in 0..f.params { if !f.locals[k].in_memory { got[k] = Some(A0 + k as u32); } } }
        // In a function that calls nothing, argument registers are free to use and need no saving.
        let pool: Vec<R> = if g.leaf { (f.params as u32..8).map(|k| A0 + k).chain(SAVED).collect() } else { SAVED.to_vec() };
        for k in order {
            if got[k].is_some() { continue; }
            let l = &f.locals[k];
            got[k] = pool.iter().copied().find(|r| !got.iter().enumerate().any(|(j, q)| *q == Some(*r) && f.locals[j].from < l.to && l.from < f.locals[j].to));
        }
        let mut frame = if g.leaf { 0 } else { 28 };
        for (k, r) in got.iter().enumerate() {
            g.places.push(match r { Some(r) => Place::Reg(*r), None => { let s = (size(&f.locals[k].ty) + 3) & !3; frame += s; Place::Stack(frame - s) } });
        }
        g.stmt(&f.body)?;
        if !g.spill && !g.leaf { /* the scratch area stays reserved; it is only 28 bytes */ }
        // Slots for values set aside in very deep expressions come after everything else.
        for l in &mut g.out { if let Some(k) = l.find("@hold") { let e = l[k..].find('(').unwrap() + k; let i: u32 = l[k + 5..e].parse().unwrap(); l.replace_range(k..e, &(frame + 4 * i).to_string()); } }
        frame += 4 * g.held_max as u32;
        let mut saved: Vec<R> = got.iter().flatten().copied().filter(|r| SAVED.contains(r)).collect();
        saved.sort();
        saved.dedup();
        if !g.leaf { saved.insert(0, 1); }
        let total = (frame + 4 * saved.len() as u32 + 15) & !15;
        label = g.label;
        let _ = write!(text, "    .loc {}\n{}:\n", f.pos, f.name);
        let adj = |t: &mut String, n: i32| { if n != 0 { if (-2048..2048).contains(&n) { let _ = writeln!(t, "    addi sp, sp, {n}"); } else { let _ = writeln!(t, "    li t0, {n}\n    add sp, sp, t0"); } } };
        // Saved registers sit at the top; with a big frame, move sp in two steps so they stay in reach.
        let first = if total > 2000 { 64 } else { total };
        adj(&mut text, -(first as i32));
        for (i, r) in saved.iter().enumerate() { let _ = writeln!(text, "    sw {}, {}(sp)", ABI[*r as usize], first - 4 - 4 * i as u32); }
        adj(&mut text, first as i32 - total as i32);
        for k in 0..f.params {
            let a = ABI[A0 as usize + k];
            match g.places[k] { Place::Reg(r) => if r != A0 + k as u32 { let _ = writeln!(text, "    mv {}, {a}", ABI[r as usize]); }, Place::Stack(o) => { let _ = writeln!(text, "    sw {a}, {o}(sp)"); } }
        }
        for l in tidy(g.out, &g.ret) { text.push_str(&l); text.push('\n'); }
        let _ = writeln!(text, "{}:", g.ret);
        adj(&mut text, total as i32 - first as i32);
        for (i, r) in saved.iter().enumerate() { let _ = writeln!(text, "    lw {}, {}(sp)", ABI[*r as usize], first - 4 - 4 * i as u32); }
        adj(&mut text, first as i32);
        text.push_str("    ret\n");
        let _ = writeln!(debug, "func\t{}\t{}\t{total}", f.name, f.pos);
        for (l, p) in f.locals.iter().zip(&g.places) {
            let at = match p { Place::Reg(r) => format!("x{r}"), Place::Stack(o) => format!("{o}") };
            let _ = writeln!(debug, "local\t{}\t{}\t{at}\t{}\t{}", l.name, show(&l.ty), l.pos, l.end_pos);
        }
    }
    let mut data = String::from("    .data\n");
    let mut gs: Vec<&Global> = u.globals.iter().collect();
    gs.sort_by_key(|g| !small.contains(&g.name));
    for g in gs {
        if !text.contains(&g.name) && !u.globals.iter().any(|h| h.uses.contains(&g.name)) { continue; }
        let al = if small.contains(&g.name) { 2 } else { g.align.max(4).trailing_zeros() };
        let _ = write!(data, "    .align {al}\n{}:\n", g.name);
        if g.init.is_empty() { let _ = writeln!(data, "    .space {}", g.size); }
        for i in &g.init {
            let _ = match i { Init::Val(n, v) => writeln!(data, "    {} {v}", match n { 1 => ".byte", 2 => ".half", _ => ".word" }), Init::Sym(s, o) => writeln!(data, "    .word {s}+{o}"), Init::Zero(n) => writeln!(data, "    .space {n}") };
        }
        if !g.name.starts_with('.') { let _ = writeln!(debug, "global\t{}\t{}\t{}", g.name, show(&g.ty), g.pos); }
    }
    Ok((text + &data + "    .text\n", debug))
}
fn show(t: &Ty) -> String { match t { Ty::Void => "void".into(), Ty::Int => "int".into(), Ty::Uint => "uint".into(), Ty::Char => "char".into(), Ty::Short => "short".into(), Ty::Ptr(p) => show(p) + "*", Ty::Arr(e, n) => format!("{}[{n}]", show(e)), Ty::Struct(_) => "struct".into() } }

/// Drop jumps to the very next line and code that nothing can reach.
fn tidy(v: Vec<String>, ret: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    let mut dead = false;
    for l in v {
        if l.ends_with(':') { dead = false; if let Some(k) = out.iter().rposition(|p| !p.ends_with(':') && !p.contains(".loc")) { if out[k] == format!("    j {}", &l[..l.len() - 1]) { out.remove(k); } } }
        if dead && !l.contains(".loc") { continue; }
        dead |= l.starts_with("    j ");
        out.push(l);
    }
    if let Some(k) = out.iter().rposition(|p| !p.contains(".loc")) { if out[k] == format!("    j {ret}") { out.remove(k); } }
    out
}

fn needs_call(op: Op, b: &E) -> bool {
    match op {
        Op::Mul => !matches!(b.k, K::Num(v) if shifts(v).is_some()),
        Op::Div | Op::Mod => !matches!(b.k, K::Num(v) if v > 0 && (v as u32).is_power_of_two()),
        _ => false,
    }
}
fn has_call(e: &E) -> bool {
    match &e.k {
        K::Num(_) | K::Global(..) | K::Local(..) => false,
        K::Call(..) => true,
        K::Deref(a) | K::Addr(a) | K::Not(a) | K::Trunc(a) => has_call(a),
        K::Bin(op, a, b) | K::Update(op, a, b, _) => needs_call(*op, b) || has_call(a) || has_call(b),
        K::AndAnd(a, b) | K::OrOr(a, b) | K::Assign(a, b) => has_call(a) || has_call(b),
        K::Cond(a, b, c) => has_call(a) || has_call(b) || has_call(c),
    }
}
fn has_call_s(s: &S) -> bool {
    match s {
        S::Expr(e) => has_call(e), S::If(c, a, b) => has_call(c) || has_call_s(a) || b.as_ref().is_some_and(|b| has_call_s(b)),
        S::While(c, b) | S::Do(b, c) => has_call(c) || has_call_s(b),
        S::For(i, c, st, b) => has_call_s(i) || c.as_ref().is_some_and(has_call) || st.as_ref().is_some_and(has_call) || has_call_s(b),
        S::Return(e, _) => e.as_ref().is_some_and(has_call), S::Break(_) | S::Continue(_) => false, S::Block(v) => v.iter().any(has_call_s),
        S::Switch(e, _, b, _) => has_call(e) || b.iter().any(has_call_s), S::Asm(..) => true,
    }
}
/// Multiply by a constant as up to three shifted copies: [(shift, minus)].
fn shifts(v: i32) -> Option<Vec<(u32, bool)>> {
    let mut out = vec![];
    let mut n = v as i64;
    if n == 0 { return None; }
    let mut k = 0;
    while n != 0 {
        if n & 1 != 0 { let d = 2 - (n & 3); out.push((k, d < 0)); n -= d; } // non-adjacent form
        n >>= 1;
        k += 1;
    }
    (out.len() <= 3 && k <= 32).then_some(out)
}
fn small(v: i32) -> bool { (-2048..2048).contains(&v) }
fn n(r: R) -> &'static str { ABI[r as usize] }

impl Gen {
    fn put(&mut self, s: String) { self.out.push(format!("    {s}")); }
    fn lab(&mut self) -> String { self.label += 1; format!(".L{}", self.label) }
    fn mark(&mut self, l: &str) { self.out.push(format!("{l}:")); }
    fn at(&mut self, pos: u32) { if pos != 0 && pos != self.loc { self.loc = pos; self.put(format!(".loc {pos}")); } }
    fn alloc(&mut self, pos: u32) -> Res<R> {
        for (k, u) in self.used.iter_mut().enumerate() { if !*u { *u = true; return Ok(TEMPS[k]); } }
        Err(Error { pos, msg: "this expression is too complicated; split it into two steps".into() })
    }
    fn free(&mut self, r: R) { if let Some(k) = TEMPS.iter().position(|t| *t == r) { self.used[k] = false; } }
    fn mv(&mut self, d: R, s: R) { if d != s { self.put(format!("mv {}, {}", n(d), n(s))); } }

    fn addr(&mut self, e: &E) -> Res<Addr> {
        match &e.k {
            K::Global(s, o) => {
                debug_assert!(self.sizes.contains_key(s));
                if self.small.contains(s) { return Ok(Addr { base: GP, off: format!("%gprel({s}+{o})") }); }
                let t = self.alloc(e.pos)?;
                self.put(format!("lui {}, %hi({s}+{o})", n(t)));
                Ok(Addr { base: t, off: format!("%lo({s}+{o})") })
            }
            K::Local(k, o) => {
                let Place::Stack(s) = self.places[*k] else { unreachable!() };
                let o = s as i32 + o;
                if small(o) { return Ok(Addr { base: SP, off: o.to_string() }); }
                let t = self.alloc(e.pos)?;
                self.put(format!("li {}, {o}", n(t)));
                self.put(format!("add {0}, {0}, sp", n(t)));
                Ok(Addr { base: t, off: "0".into() })
            }
            K::Deref(p) => match &p.k {
                K::Num(v) => { let t = self.alloc(e.pos)?; self.put(format!("lui {}, %hi({})", n(t), *v as u32)); Ok(Addr { base: t, off: format!("%lo({})", *v as u32) }) }
                K::Bin(Op::Add, a, b) => {
                    if let K::Num(v) = b.k { if small(v) { let r = self.gen(a, None)?; return Ok(Addr { base: r, off: v.to_string() }); } }
                    if let K::Addr(g) = &a.k { if let K::Global(s, o) = &g.k {
                        let i = self.gen(b, None)?;
                        let t = self.alloc(e.pos)?;
                        self.put(format!("lui {}, %hi({s}+{o})", n(t)));
                        self.put(format!("add {0}, {0}, {1}", n(t), n(i)));
                        self.free(i);
                        return Ok(Addr { base: t, off: format!("%lo({s}+{o})") });
                    } }
                    let r = self.gen(p, None)?;
                    Ok(Addr { base: r, off: "0".into() })
                }
                _ => { let r = self.gen(p, None)?; Ok(Addr { base: r, off: "0".into() }) }
            },
            _ => unreachable!("not a place"),
        }
    }
    fn load(&mut self, t: &Ty, d: R, a: &Addr) { let op = match t { Ty::Char => "lbu", Ty::Short => "lh", _ => "lw" }; self.put(format!("{op} {}, {}({})", n(d), a.off, n(a.base))); }
    fn store(&mut self, t: &Ty, s: R, a: &Addr) { let op = match t { Ty::Char => "sb", Ty::Short => "sh", _ => "sw" }; self.put(format!("{op} {}, {}({})", n(s), a.off, n(a.base))); }

    fn runtime(&mut self, name: &str, a: R, b: R, d: R) {
        // These helpers only touch a0-a3, so scratch registers survive them.
        if b == A0 { self.mv(11, b); self.mv(A0, a); } else { self.mv(A0, a); self.mv(11, b); }
        self.put(format!("call {name}"));
        self.mv(d, A0);
    }
    fn trunc(&mut self, t: &Ty, d: R, s: R) {
        match t {
            Ty::Char => self.put(format!("andi {}, {}, 255", n(d), n(s))),
            Ty::Short => { self.put(format!("slli {}, {}, 16", n(d), n(s))); self.put(format!("srai {0}, {0}, 16", n(d))); }
            _ => self.mv(d, s),
        }
    }

    /// d = a op b. `a` is already in a register; `b` is worked out here unless it is a constant.
    fn op(&mut self, op: Op, uns: bool, a: R, b: &E, d: R, pos: u32) -> Res<()> {
        let (dn, an) = (n(d), n(a));
        if let K::Num(v) = b.k {
            let imm = match op {
                Op::Add if small(v) => Some("addi"), Op::And if small(v) => Some("andi"), Op::Or if small(v) => Some("ori"), Op::Xor if small(v) => Some("xori"),
                Op::Shl => Some("slli"), Op::Shr => Some(if uns { "srli" } else { "srai" }), Op::Lt if small(v) => Some(if uns { "sltiu" } else { "slti" }), _ => None,
            };
            if let Some(i) = imm { let v = if matches!(op, Op::Shl | Op::Shr) { v & 31 } else { v }; self.put(format!("{i} {dn}, {an}, {v}")); return Ok(()); }
            match op {
                Op::Le if v < 2047 && v >= -2048 && !uns => { self.put(format!("slti {dn}, {an}, {}", v + 1)); return Ok(()); }
                Op::Eq | Op::Ne if small(-v) || v == 0 => {
                    let s = if v == 0 { a } else { self.put(format!("addi {dn}, {an}, {}", -v)); d };
                    self.put(format!("{} {dn}, {}", if op == Op::Eq { "seqz" } else { "snez" }, n(s)));
                    return Ok(());
                }
                Op::Mul if shifts(v).is_some() => {
                    let s = shifts(v).unwrap();
                    if s.len() == 1 && !s[0].1 { self.put(format!("slli {dn}, {an}, {}", s[0].0)); return Ok(()); }
                    let (acc, t) = (self.alloc(pos)?, self.alloc(pos)?);
                    for (k, (sh, neg)) in s.iter().rev().enumerate() {
                        let src = if *sh == 0 { a } else { let to = if k == 0 && !neg { acc } else { t }; self.put(format!("slli {}, {an}, {sh}", n(to))); to };
                        if k == 0 { if *neg { self.put(format!("neg {}, {}", n(acc), n(src))); } else { self.mv(acc, src); } }
                        else { self.put(format!("{} {1}, {1}, {2}", if *neg { "sub" } else { "add" }, n(acc), n(src))); }
                    }
                    self.mv(d, acc);
                    self.free(acc);
                    self.free(t);
                    return Ok(());
                }
                Op::Div | Op::Mod if v > 0 && (v as u32).is_power_of_two() => {
                    let k = v.trailing_zeros();
                    if uns { if op == Op::Div { self.put(format!("srli {dn}, {an}, {k}")); } else if small(v - 1) { self.put(format!("andi {dn}, {an}, {}", v - 1)); } else { self.put(format!("slli {dn}, {an}, {}", 32 - k)); self.put(format!("srli {dn}, {dn}, {}", 32 - k)); } return Ok(()); }
                    if k == 0 { self.put(format!("li {dn}, 0")); return Ok(()); }
                    // Round towards zero: negative numbers get 2^k - 1 added first.
                    let t = self.alloc(pos)?;
                    let tn = n(t);
                    self.put(format!("srai {tn}, {an}, 31"));
                    self.put(format!("srli {tn}, {tn}, {}", 32 - k));
                    self.put(format!("add {tn}, {tn}, {an}"));
                    if op == Op::Div { self.put(format!("srai {dn}, {tn}, {k}")); }
                    else { self.put(format!("srai {tn}, {tn}, {k}")); self.put(format!("slli {tn}, {tn}, {k}")); self.put(format!("sub {dn}, {an}, {tn}")); }
                    self.free(t);
                    return Ok(());
                }
                _ => {}
            }
        }
        let r = self.gen(b, None)?;
        self.op_reg(op, uns, a, r, d);
        self.free(r);
        Ok(())
    }
    fn op_reg(&mut self, op: Op, uns: bool, a: R, r: R, d: R) {
        let (dn, an, rn) = (n(d), n(a), n(r));
        match op {
            Op::Add => self.put(format!("add {dn}, {an}, {rn}")), Op::Sub => self.put(format!("sub {dn}, {an}, {rn}")),
            Op::And => self.put(format!("and {dn}, {an}, {rn}")), Op::Or => self.put(format!("or {dn}, {an}, {rn}")), Op::Xor => self.put(format!("xor {dn}, {an}, {rn}")),
            Op::Shl => self.put(format!("sll {dn}, {an}, {rn}")), Op::Shr => self.put(format!("{} {dn}, {an}, {rn}", if uns { "srl" } else { "sra" })),
            Op::Lt => self.put(format!("{} {dn}, {an}, {rn}", if uns { "sltu" } else { "slt" })),
            Op::Le => { self.put(format!("{} {dn}, {rn}, {an}", if uns { "sltu" } else { "slt" })); self.put(format!("xori {dn}, {dn}, 1")); }
            Op::Eq | Op::Ne => { self.put(format!("xor {dn}, {an}, {rn}")); self.put(format!("{} {dn}, {dn}", if op == Op::Eq { "seqz" } else { "snez" })); }
            Op::Mul => self.runtime("__mul", a, r, d),
            Op::Div => self.runtime(if uns { "__udiv" } else { "__div" }, a, r, d),
            Op::Mod => self.runtime(if uns { "__umod" } else { "__mod" }, a, r, d),
        }
    }
    /// With few scratch registers left, park a value on the stack while something big is worked out.
    fn hold(&mut self, r: R, next: &E) -> Option<usize> {
        if !self.is_temp(r) || self.used.iter().filter(|u| !**u).count() >= 4 || matches!(next.k, K::Num(_) | K::Local(..) | K::Global(..)) { return None; }
        let k = self.held;
        self.held += 1;
        self.held_max = self.held_max.max(self.held);
        self.put(format!("sw {}, @hold{k}(sp)", n(r)));
        self.free(r);
        Some(k)
    }
    fn take_back(&mut self, k: usize, pos: u32) -> Res<R> { let r = self.alloc(pos)?; self.put(format!("lw {}, @hold{k}(sp)", n(r))); self.held = k; Ok(r) }

    /// Work out `e`. With `want`, the answer ends up there; it is only written in the last step.
    fn gen(&mut self, e: &E, want: Option<R>) -> Res<R> {
        let pos = e.pos;
        match &e.k {
            K::Num(0) if want.is_none() => Ok(0),
            K::Num(v) => { let d = self.dest(want, pos)?; self.put(format!("li {}, {v}", n(d))); Ok(d) }
            K::Local(k, _) if matches!(self.places[*k], Place::Reg(_)) => {
                let Place::Reg(r) = self.places[*k] else { unreachable!() };
                if let Some(d) = want { self.mv(d, r); Ok(d) } else { Ok(r) }
            }
            K::Local(..) | K::Global(..) | K::Deref(_) => {
                let a = self.addr(e)?;
                self.free(a.base);
                let d = self.dest(want, pos)?;
                self.load(&e.ty, d, &a);
                Ok(d)
            }
            K::Addr(p) => {
                if let K::Global(s, o) = &p.k { if !self.small.contains(s) { let d = self.dest(want, pos)?; self.put(format!("la {}, {s}+{o}", n(d))); return Ok(d); } }
                let a = self.addr(p)?;
                self.free(a.base);
                let d = self.dest(want, pos)?;
                self.put(format!("addi {}, {}, {}", n(d), n(a.base), a.off));
                Ok(d)
            }
            K::Trunc(a) if !matches!(e.ty, Ty::Char | Ty::Short) => self.gen(a, want),
            K::Trunc(a) => { let r = self.gen(a, None)?; self.free(r); let d = self.dest(want, pos)?; self.trunc(&e.ty, d, r); Ok(d) }
            K::Bin(op, a, b) => {
                let uns = a.ty.unsigned() || (b.ty.unsigned() && !matches!(op, Op::Shl | Op::Shr));
                if let (Op::Sub, K::Num(0)) = (op, &a.k) { let r = self.gen(b, None)?; self.free(r); let d = self.dest(want, pos)?; self.put(format!("neg {}, {}", n(d), n(r))); return Ok(d); }
                let r = self.gen(a, None)?;
                if let Some(k) = self.hold(r, b) {
                    let y = self.gen(b, None)?;
                    let x = self.take_back(k, pos)?;
                    self.op_reg(*op, uns, x, y, x);
                    self.free(y);
                    if let Some(w) = want { self.mv(w, x); self.free(x); return Ok(w); }
                    return Ok(x);
                }
                // `want` may be a variable that `b` still reads, but `op` writes it only at the end.
                let d = match want { Some(d) if !(needs_two_steps(*op, b) && uses(b, d, self)) => d, _ => if self.is_temp(r) { r } else { self.alloc(pos)? } };
                self.op(*op, uns, r, b, d, pos)?;
                if r != d { self.free(r); }
                if let Some(w) = want { if w != d { self.mv(w, d); self.free(d); return Ok(w); } }
                Ok(d)
            }
            K::Not(_) | K::AndAnd(..) | K::OrOr(..) => {
                if let K::Not(a) = &e.k { if !matches!(a.k, K::AndAnd(..) | K::OrOr(..) | K::Not(_)) { let r = self.gen(a, None)?; self.free(r); let d = self.dest(want, pos)?; self.put(format!("seqz {}, {}", n(d), n(r))); return Ok(d); } }
                let (no, end) = (self.lab(), self.lab());
                self.branch(e, &no, false)?;
                let d = self.dest(want, pos)?;
                self.put(format!("li {}, 1", n(d)));
                self.put(format!("j {end}"));
                self.mark(&no);
                self.put(format!("li {}, 0", n(d)));
                self.mark(&end);
                Ok(d)
            }
            K::Cond(c, a, b) => {
                let (no, end) = (self.lab(), self.lab());
                self.branch(c, &no, false)?;
                let d = self.dest(want, pos)?;
                self.gen(a, Some(d))?;
                self.put(format!("j {end}"));
                self.mark(&no);
                self.gen(b, Some(d))?;
                self.mark(&end);
                Ok(d)
            }
            K::Assign(l, r) => {
                if let K::Local(k, _) = &l.k { if let Place::Reg(d) = self.places[*k] {
                    self.gen(r, Some(d))?;
                    return if let Some(w) = want { self.mv(w, d); Ok(w) } else { Ok(d) };
                } }
                let v = self.gen(r, None)?;
                let a = self.addr(l)?;
                self.store(&l.ty, v, &a);
                self.free(a.base);
                if let Some(w) = want { self.mv(w, v); self.free(v); return Ok(w); }
                Ok(v)
            }
            K::Update(op, l, r, old) => {
                let uns = l.ty.unsigned() || (r.ty.unsigned() && !matches!(op, Op::Shl | Op::Shr));
                let cut = matches!(l.ty, Ty::Char | Ty::Short);
                if let K::Local(k, _) = &l.k { if let Place::Reg(v) = self.places[*k] {
                    let mut kept = None;
                    if *old { let d = self.dest(want, pos)?; self.mv(d, v); kept = Some(d); }
                    if cut || (needs_two_steps(*op, r) && uses(r, v, self)) { let t = self.alloc(pos)?; self.op(*op, uns, v, r, t, pos)?; self.trunc(&l.ty, v, t); self.free(t); }
                    else { self.op(*op, uns, v, r, v, pos)?; }
                    return Ok(match (kept, want) { (Some(d), _) => d, (_, Some(w)) => { self.mv(w, v); w } _ => v });
                } }
                // Work the right side out first if it makes calls, so the address does not have to survive them.
                let held;
                let mut rr: &E = r;
                let mut tmp = None;
                if has_call(r) { let t = self.gen(r, None)?; tmp = Some(t); held = E { k: K::Num(0), ty: r.ty.clone(), pos }; rr = &held; }
                let a = self.addr(l)?;
                let cur = self.alloc(pos)?;
                self.load(&l.ty, cur, &a);
                let new = if *old { self.alloc(pos)? } else { cur };
                if let Some(t) = tmp { self.op_reg(*op, uns, cur, t, new); self.free(t); } else { self.op(*op, uns, cur, rr, new, pos)?; }
                self.store(&l.ty, new, &a);
                self.free(a.base);
                if *old { self.free(new); } else if cut { self.trunc(&l.ty, new, new); }
                if let Some(w) = want { self.mv(w, cur); self.free(cur); return Ok(w); }
                Ok(cur)
            }
            K::Call(name, args) => {
                // Arguments that make calls themselves go first and wait in scratch registers.
                let mut wait = vec![];
                for (k, a) in args.iter().enumerate() { if has_call(a) {
                    let r = self.gen(a, None)?;
                    let next = args[k + 1..].iter().find(|a| has_call(a));
                    let h = next.and_then(|x| self.hold(r, x));
                    wait.push((k, r, h));
                } }
                for (k, a) in args.iter().enumerate() { if !has_call(a) { self.gen(a, Some(A0 + k as u32))?; } }
                for (k, r, h) in wait.iter().rev() { if let Some(h) = h { self.put(format!("lw {}, @hold{h}(sp)", n(A0 + *k as u32))); self.held = *h; } else { self.mv(A0 + *k as u32, *r); self.free(*r); } }
                let live: Vec<usize> = (0..7).filter(|k| self.used[*k]).collect();
                for k in &live { self.spill = true; self.put(format!("sw {}, {}(sp)", n(TEMPS[*k]), 4 * k)); }
                self.put(format!("call {name}"));
                for k in &live { self.put(format!("lw {}, {}(sp)", n(TEMPS[*k]), 4 * k)); }
                if e.ty == Ty::Void { return Ok(0); }
                let d = self.dest(want, pos)?;
                self.mv(d, A0);
                Ok(d)
            }
        }
    }
    fn is_temp(&self, r: R) -> bool { TEMPS.contains(&r) }
    fn dest(&mut self, want: Option<R>, pos: u32) -> Res<R> { match want { Some(d) => Ok(d), None => self.alloc(pos) } }

    /// Jump to `to` when the truth of `e` equals `when`; otherwise carry on.
    fn branch(&mut self, e: &E, to: &str, when: bool) -> Res<()> {
        match &e.k {
            K::Num(v) => { if (*v != 0) == when { self.put(format!("j {to}")); } Ok(()) }
            K::Not(a) => self.branch(a, to, !when),
            K::AndAnd(a, b) | K::OrOr(a, b) => {
                let and = matches!(e.k, K::AndAnd(..));
                if and == when { let skip = self.lab(); self.branch(a, &skip, !when)?; self.branch(b, to, when)?; self.mark(&skip); Ok(()) }
                else { self.branch(a, to, when)?; self.branch(b, to, when) }
            }
            K::Bin(op @ (Op::Eq | Op::Ne | Op::Lt | Op::Le), a, b) => {
                let uns = a.ty.unsigned() || b.ty.unsigned();
                let mut x = self.gen(a, None)?;
                let h = self.hold(x, b);
                let y = self.gen(b, None)?;
                if let Some(k) = h { x = self.take_back(k, e.pos)?; }
                let u = if uns { "u" } else { "" };
                let (x_, y_) = (n(x), n(y));
                self.put(match (op, when) {
                    (Op::Eq, true) | (Op::Ne, false) => format!("beq {x_}, {y_}, {to}"), (Op::Eq, false) | (Op::Ne, true) => format!("bne {x_}, {y_}, {to}"),
                    (Op::Lt, true) => format!("blt{u} {x_}, {y_}, {to}"), (Op::Lt, false) => format!("bge{u} {x_}, {y_}, {to}"),
                    (_, true) => format!("bge{u} {y_}, {x_}, {to}"), (_, false) => format!("blt{u} {y_}, {x_}, {to}"),
                });
                self.free(x);
                self.free(y);
                Ok(())
            }
            _ => { let r = self.gen(e, None)?; self.put(format!("{} {}, {to}", if when { "bnez" } else { "beqz" }, n(r))); self.free(r); Ok(()) }
        }
    }

    fn drop_value(&mut self, e: &E) -> Res<()> {
        self.at(e.pos);
        // x++ as a statement does not need the old value
        if let K::Update(op, l, r, true) = &e.k { let e = E { k: K::Update(*op, l.clone(), r.clone(), false), ty: e.ty.clone(), pos: e.pos }; let r = self.gen(&e, None)?; self.free(r); return Ok(()); }
        let r = self.gen(e, None)?;
        self.free(r);
        Ok(())
    }
    fn stmt(&mut self, s: &S) -> Res<()> {
        match s {
            S::Block(v) => { for s in v { self.stmt(s)?; } }
            S::Expr(e) => self.drop_value(e)?,
            S::Asm(t, pos) => { self.at(*pos); self.put(t.clone()); }
            S::If(c, a, b) => {
                self.at(c.pos);
                let no = self.lab();
                self.branch(c, &no, false)?;
                self.stmt(a)?;
                if let Some(b) = b { let end = self.lab(); self.put(format!("j {end}")); self.mark(&no); self.stmt(b)?; self.mark(&end); } else { self.mark(&no); }
            }
            S::While(c, b) => self.looped(Some(c), None, b)?,
            S::For(i, c, st, b) => { self.stmt(i)?; self.looped(c.as_ref(), st.as_ref(), b)?; }
            S::Do(b, c) => {
                let (top, next, end) = (self.lab(), self.lab(), self.lab());
                self.mark(&top);
                self.exits.push((end.clone(), next.clone()));
                self.stmt(b)?;
                self.exits.pop();
                self.mark(&next);
                self.at(c.pos);
                self.branch(c, &top, true)?;
                self.mark(&end);
            }
            S::Return(e, pos) => {
                self.at(*pos);
                if let Some(e) = e {
                    if self.leaf { let r = self.gen(e, None)?; self.mv(A0, r); self.free(r); } else { self.gen(e, Some(A0))?; }
                }
                let r = self.ret.clone();
                self.put(format!("j {r}"));
            }
            S::Break(pos) => { self.at(*pos); let t = self.exits.last().unwrap().0.clone(); self.put(format!("j {t}")); }
            S::Continue(pos) => { self.at(*pos); let t = self.exits.iter().rev().find(|x| !x.1.is_empty()).unwrap().1.clone(); self.put(format!("j {t}")); }
            S::Switch(v, cases, body, pos) => {
                self.at(*pos);
                let r = self.gen(v, None)?;
                let end = self.lab();
                let labels: Vec<String> = cases.iter().map(|_| self.lab()).collect();
                for ((k, _), l) in cases.iter().zip(&labels) {
                    match k { Some(0) => self.put(format!("beqz {}, {l}", n(r))), Some(k) => { let t = self.alloc(*pos)?; self.put(format!("li {}, {k}", n(t))); self.put(format!("beq {}, {}, {l}", n(r), n(t))); self.free(t); } None => {} }
                }
                self.free(r);
                let other = cases.iter().position(|c| c.0.is_none()).map(|k| labels[k].clone()).unwrap_or(end.clone());
                self.put(format!("j {other}"));
                self.exits.push((end.clone(), String::new()));
                for (k, s) in body.iter().enumerate() {
                    for (c, l) in cases.iter().zip(&labels) { if c.1 == k { self.mark(l); } }
                    self.stmt(s)?;
                }
                for (c, l) in cases.iter().zip(&labels) { if c.1 == body.len() { self.mark(l); } }
                self.exits.pop();
                self.mark(&end);
            }
        }
        Ok(())
    }
    /// The test sits at the bottom, so each time round costs one jump instead of two.
    fn looped(&mut self, c: Option<&E>, step: Option<&E>, b: &S) -> Res<()> {
        let (top, next, test, end) = (self.lab(), self.lab(), self.lab(), self.lab());
        if let Some(c) = c { self.at(c.pos); self.put(format!("j {test}")); }
        self.mark(&top);
        self.exits.push((end.clone(), next.clone()));
        self.stmt(b)?;
        self.exits.pop();
        self.mark(&next);
        if let Some(s) = step { self.drop_value(s)?; }
        self.mark(&test);
        match c { Some(c) => { self.at(c.pos); self.branch(c, &top, true)?; } None => self.put(format!("j {top}")) }
        self.mark(&end);
        Ok(())
    }
}
/// Operations that write their destination before they have finished reading the second operand.
fn needs_two_steps(op: Op, b: &E) -> bool { !matches!(b.k, K::Num(_)) && matches!(op, Op::Mul | Op::Div | Op::Mod) }
fn uses(e: &E, r: R, g: &Gen) -> bool {
    match &e.k {
        K::Local(k, _) => matches!(g.places[*k], Place::Reg(q) if q == r), K::Num(_) | K::Global(..) => false,
        K::Deref(a) | K::Addr(a) | K::Not(a) | K::Trunc(a) => uses(a, r, g),
        K::Bin(_, a, b) | K::Update(_, a, b, _) | K::AndAnd(a, b) | K::OrOr(a, b) | K::Assign(a, b) => uses(a, r, g) || uses(b, r, g),
        K::Cond(a, b, c) => uses(a, r, g) || uses(b, r, g) || uses(c, r, g), K::Call(_, a) => a.iter().any(|a| uses(a, r, g)),
    }
}
