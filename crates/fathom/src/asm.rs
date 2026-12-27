//! The assembler: text in, memory image out. Two sections (.text from address 0, then .data).
use crate::disasm::ABI;
use std::collections::HashMap;

#[derive(Debug, Clone)]
pub struct Diag { pub line: u32, pub msg: String }
#[derive(Default, Debug, Clone)]
pub struct Program {
    pub image: Vec<u8>,
    pub text_len: u32,
    pub symbols: Vec<(String, u32)>,
    /// (address, source position) pairs in address order. The position is whatever `.loc` last said, else the assembly line.
    pub lines: Vec<(u32, u32)>,
}

pub fn reg(s: &str) -> Option<u32> {
    if s == "fp" { return Some(8); }
    ABI.iter().position(|r| *r == s).map(|r| r as u32)
        .or_else(|| s.strip_prefix('x').and_then(|n| n.parse().ok()).filter(|n: &u32| *n < 32))
}

#[derive(Clone, Debug)]
enum Item { Ins(String, Vec<String>), Bytes(Vec<u8>), Words(u32, Vec<String>), Space(u32), Align(u32), Label(String) }
struct Entry { item: Item, line: u32, src: u32, data: bool, addr: u32, size: u32 }

struct Syms { map: HashMap<String, u32>, gp: u32 }

fn number(s: &str) -> Option<i64> {
    let (neg, t) = match s.strip_prefix('-') { Some(t) => (true, t.trim()), None => (false, s) };
    let v = if let Some(h) = t.strip_prefix("0x").or(t.strip_prefix("0X")) { i64::from_str_radix(&h.replace('_', ""), 16).ok()? }
        else if let Some(b) = t.strip_prefix("0b") { i64::from_str_radix(&b.replace('_', ""), 2).ok()? }
        else if t.len() >= 3 && t.starts_with('\'') && t.ends_with('\'') { unescape(&t[1..t.len() - 1]).ok()?.first().copied()? as i64 }
        else if t.starts_with(|c: char| c.is_ascii_digit()) { t.replace('_', "").parse().ok()? } else { return None };
    Some(if neg { -v } else { v })
}

pub fn unescape(s: &str) -> Result<Vec<u8>, String> {
    let mut out = vec![];
    let mut it = s.bytes();
    while let Some(c) = it.next() {
        if c != b'\\' { out.push(c); continue; }
        out.push(match it.next() { Some(b'n') => 10, Some(b't') => 9, Some(b'r') => 13, Some(b'0') => 0, Some(b'\\') => b'\\', Some(b'"') => b'"', Some(b'\'') => b'\'',
            _ => return Err("unknown escape after \\".into()) });
    }
    Ok(out)
}

impl Syms {
    fn value(&self, s: &str) -> Result<i64, String> {
        let s = s.trim();
        for (p, f) in [("%hi(", 0), ("%lo(", 1), ("%gprel(", 2)] {
            if let Some(r) = s.strip_prefix(p) {
                let v = self.value(r.strip_suffix(')').ok_or("missing )")?)? as u32;
                return Ok(match f { 0 => (v.wrapping_add(0x800) >> 12) as i64, 1 => ((v << 20) as i32 >> 20) as i64, _ => v.wrapping_sub(self.gp) as i32 as i64 });
            }
        }
        if let Some(v) = number(s) { return Ok(v); }
        // sums and differences, split at the last + or - that is not a leading sign
        if let Some(k) = s.rfind(['+', '-']).filter(|k| *k > 0 && !s.ends_with('\'')) {
            let (a, b) = (self.value(&s[..k])?, self.value(&s[k + 1..])?);
            return Ok(if s.as_bytes()[k] == b'+' { a + b } else { a - b });
        }
        self.map.get(s).map(|v| *v as i64).ok_or_else(|| if s.is_empty() { "something is missing here".into() } else { format!("`{s}` is not defined") })
    }
}

fn split_args(s: &str) -> Vec<String> {
    let (mut out, mut cur, mut q) = (vec![], String::new(), None);
    let mut esc = false;
    for c in s.chars() {
        match q {
            Some(k) => { cur.push(c); if esc { esc = false } else if c == '\\' { esc = true } else if c == k { q = None } }
            None if c == '"' || c == '\'' => { q = Some(c); cur.push(c) }
            None if c == ',' => { out.push(cur.trim().to_string()); cur.clear() }
            None => cur.push(c),
        }
    }
    if !cur.trim().is_empty() || !out.is_empty() { out.push(cur.trim().to_string()); }
    out
}

fn strip_comment(l: &str) -> &str {
    let (mut q, mut esc) = (None, false);
    for (i, c) in l.char_indices() {
        match q {
            Some(k) => if esc { esc = false } else if c == '\\' { esc = true } else if c == k { q = None },
            None => match c { '"' | '\'' => q = Some(c), '#' | ';' => return &l[..i], '/' if l[i..].starts_with("//") => return &l[..i], _ => {} },
        }
    }
    l
}

const R_OPS: &[(&str, u32, u32)] = &[("add", 0, 0), ("sub", 0, 32), ("sll", 1, 0), ("slt", 2, 0), ("sltu", 3, 0), ("xor", 4, 0), ("srl", 5, 0), ("sra", 5, 32), ("or", 6, 0), ("and", 7, 0)];
const I_OPS: &[(&str, u32)] = &[("addi", 0), ("slti", 2), ("sltiu", 3), ("xori", 4), ("ori", 6), ("andi", 7)];
const LOADS: &[(&str, u32)] = &[("lb", 0), ("lh", 1), ("lw", 2), ("lbu", 4), ("lhu", 5)];
const STORES: &[(&str, u32)] = &[("sb", 0), ("sh", 1), ("sw", 2)];
const BRANCHES: &[(&str, u32)] = &[("beq", 0), ("bne", 1), ("blt", 4), ("bge", 5), ("bltu", 6), ("bgeu", 7)];
const CSRS: &[(&str, u32)] = &[("mstatus", 0x300), ("misa", 0x301), ("mie", 0x304), ("mtvec", 0x305), ("mscratch", 0x340), ("mepc", 0x341), ("mcause", 0x342), ("mtval", 0x343), ("mip", 0x344),
    ("mvendorid", 0xf11), ("marchid", 0xf12), ("mimpid", 0xf13), ("mhartid", 0xf14)];
fn find<T: Copy>(t: &[(&str, T)], n: &str) -> Option<T> { t.iter().find(|x| x.0 == n).map(|x| x.1) }

/// Rewrite pseudo-instructions into real ones. `known` resolves numbers only.
fn expand(op: &str, a: &[String]) -> Result<Vec<(String, Vec<String>)>, String> {
    let s = |x: &str| x.to_string();
    let g = |k: usize| a.get(k).cloned().unwrap_or_default();
    let one = |o: &str, v: Vec<String>| Ok(vec![(s(o), v)]);
    let need = |n: usize| if a.len() == n { Ok(()) } else { Err(format!("`{op}` takes {n} operand{}, found {}", if n == 1 { "" } else { "s" }, a.len())) };
    let z = || s("zero");
    match op {
        "nop" => one("addi", vec![z(), z(), s("0")]),
        "ret" => one("jalr", vec![z(), s("ra"), s("0")]),
        "li" => {
            need(2)?;
            let Some(v) = number(&g(1)) else { return Ok(vec![(s("lui"), vec![g(0), format!("%hi({})", g(1))]), (s("addi"), vec![g(0), g(0), format!("%lo({})", g(1))])]) };
            if v < i32::MIN as i64 || v > u32::MAX as i64 { return Err(format!("{v} does not fit in 32 bits")); }
            let v = v as u32 as i32;
            if (-2048..2048).contains(&v) { return one("addi", vec![g(0), z(), v.to_string()]); }
            let hi = (v as u32).wrapping_add(0x800) >> 12;
            let lo = v << 20 >> 20;
            let mut r = vec![(s("lui"), vec![g(0), hi.to_string()])];
            if lo != 0 { r.push((s("addi"), vec![g(0), g(0), lo.to_string()])); }
            Ok(r)
        }
        "la" => { need(2)?; Ok(vec![(s("lui"), vec![g(0), format!("%hi({})", g(1))]), (s("addi"), vec![g(0), g(0), format!("%lo({})", g(1))])]) }
        "mv" => { need(2)?; one("addi", vec![g(0), g(1), s("0")]) }
        "not" => { need(2)?; one("xori", vec![g(0), g(1), s("-1")]) }
        "neg" => { need(2)?; one("sub", vec![g(0), z(), g(1)]) }
        "seqz" => { need(2)?; one("sltiu", vec![g(0), g(1), s("1")]) }
        "snez" => { need(2)?; one("sltu", vec![g(0), z(), g(1)]) }
        "sltz" => { need(2)?; one("slt", vec![g(0), g(1), z()]) }
        "sgtz" => { need(2)?; one("slt", vec![g(0), z(), g(1)]) }
        "j" | "tail" => { need(1)?; one("jal", vec![z(), g(0)]) }
        "call" => { need(1)?; one("jal", vec![s("ra"), g(0)]) }
        "jal" if a.len() == 1 => one("jal", vec![s("ra"), g(0)]),
        "jr" => { need(1)?; one("jalr", vec![z(), g(0), s("0")]) }
        "jalr" if a.len() == 1 => one("jalr", vec![s("ra"), g(0), s("0")]),
        "beqz" | "bnez" | "bltz" | "bgez" => { need(2)?; one(&op[..op.len() - 1], vec![g(0), z(), g(1)]) }
        "blez" => { need(2)?; one("bge", vec![z(), g(0), g(1)]) }
        "bgtz" => { need(2)?; one("blt", vec![z(), g(0), g(1)]) }
        "bgt" | "ble" | "bgtu" | "bleu" => { need(3)?; one(match op { "bgt" => "blt", "ble" => "bge", "bgtu" => "bltu", _ => "bgeu" }, vec![g(1), g(0), g(2)]) }
        "csrr" => { need(2)?; one("csrrs", vec![g(0), g(1), z()]) }
        "csrw" | "csrs" | "csrc" => { need(2)?; one(match op { "csrw" => "csrrw", "csrs" => "csrrs", _ => "csrrc" }, vec![z(), g(0), g(1)]) }
        "csrwi" | "csrsi" | "csrci" => { need(2)?; one(match op { "csrwi" => "csrrwi", "csrsi" => "csrrsi", _ => "csrrci" }, vec![z(), g(0), g(1)]) }
        _ => one(op, a.to_vec()),
    }
}

fn encode(op: &str, a: &[String], pc: u32, sy: &Syms) -> Result<u32, String> {
    let need = |n: usize| if a.len() == n { Ok(()) } else { Err(format!("`{op}` takes {n} operand{}, found {}", if n == 1 { "" } else { "s" }, a.len())) };
    let r = |k: usize| reg(&a[k]).ok_or_else(|| format!("`{}` is not a register", a[k]));
    let small = |v: i64| if (-2048..2048).contains(&v) { Ok((v as u32) << 20) } else { Err(format!("{v} does not fit in 12 bits (-2048 to 2047)")) };
    // imm(reg)
    let mem = |k: usize| -> Result<(i64, u32), String> {
        let t = &a[k];
        let o = t.rfind('(').filter(|_| t.ends_with(')')).ok_or_else(|| format!("expected offset(register), found `{t}`"))?;
        let b = reg(t[o + 1..t.len() - 1].trim()).ok_or_else(|| format!("`{}` is not a register", &t[o + 1..t.len() - 1]))?;
        Ok((if o == 0 { 0 } else { sy.value(&t[..o])? }, b))
    };
    let rel = |k: usize, bits: u32| -> Result<u32, String> {
        let d = sy.value(&a[k])? - pc as i64;
        if d & 1 != 0 || d < -(1 << (bits - 1)) || d >= 1 << (bits - 1) { return Err(format!("`{}` is too far away or misaligned", a[k])); }
        Ok(d as u32)
    };
    if let Some((_, f3, f7)) = R_OPS.iter().find(|x| x.0 == op) { need(3)?; return Ok(f7 << 25 | r(2)? << 20 | r(1)? << 15 | f3 << 12 | r(0)? << 7 | 0x33); }
    if let Some(f3) = find(I_OPS, op) { need(3)?; return Ok(small(sy.value(&a[2])?)? | r(1)? << 15 | f3 << 12 | r(0)? << 7 | 0x13); }
    if let Some((f3, f7)) = match op { "slli" => Some((1, 0)), "srli" => Some((5, 0)), "srai" => Some((5, 32)), _ => None } {
        need(3)?;
        let v = sy.value(&a[2])?;
        if !(0..32).contains(&v) { return Err(format!("shift amount {v} must be 0 to 31")); }
        return Ok(f7 << 25 | (v as u32) << 20 | r(1)? << 15 | f3 << 12 | r(0)? << 7 | 0x13);
    }
    if let Some(f3) = find(LOADS, op) { need(2)?; let (o, b) = mem(1)?; return Ok(small(o)? | b << 15 | f3 << 12 | r(0)? << 7 | 3); }
    if let Some(f3) = find(STORES, op) { need(2)?; let (o, b) = mem(1)?; let v = small(o)? >> 20; return Ok((v >> 5) << 25 | r(0)? << 20 | b << 15 | f3 << 12 | (v & 31) << 7 | 0x23); }
    if let Some(f3) = find(BRANCHES, op) {
        need(3)?;
        let d = rel(2, 13)?;
        return Ok((d >> 12 & 1) << 31 | (d >> 5 & 63) << 25 | r(1)? << 20 | r(0)? << 15 | f3 << 12 | (d >> 1 & 15) << 8 | (d >> 11 & 1) << 7 | 0x63);
    }
    if let Some(f3) = match op { "csrrw" => Some(1), "csrrs" => Some(2), "csrrc" => Some(3), "csrrwi" => Some(5), "csrrsi" => Some(6), "csrrci" => Some(7), _ => None } {
        need(3)?;
        let c = match find(CSRS, &a[1]) { Some(c) => c, None => sy.value(&a[1])? as u32 & 0xfff };
        let s = if f3 > 4 { let v = sy.value(&a[2])?; if !(0..32).contains(&v) { return Err(format!("{v} must be 0 to 31")); } v as u32 } else { r(2)? };
        return Ok(c << 20 | s << 15 | f3 << 12 | r(0)? << 7 | 0x73);
    }
    match op {
        "lui" | "auipc" => {
            need(2)?;
            let v = sy.value(&a[1])?;
            if !(0..1 << 20).contains(&v) { return Err(format!("{v} does not fit in 20 bits")); }
            Ok((v as u32) << 12 | r(0)? << 7 | if op == "lui" { 0x37 } else { 0x17 })
        }
        "jal" => { need(2)?; let d = rel(1, 21)?; Ok((d >> 20 & 1) << 31 | (d >> 1 & 1023) << 21 | (d >> 11 & 1) << 20 | (d >> 12 & 255) << 12 | r(0)? << 7 | 0x6f) }
        "jalr" => {
            let (o, b) = if a.len() == 2 { mem(1)? } else { need(3)?; (sy.value(&a[2])?, r(1)?) };
            Ok(small(o)? | b << 15 | r(0)? << 7 | 0x67)
        }
        "fence" => Ok(0x0ff0000f), "fence.i" => Ok(0x100f), "ecall" => Ok(0x73), "ebreak" => Ok(0x100073), "mret" => Ok(0x30200073), "wfi" => Ok(0x10500073),
        _ => Err(format!("`{op}` is not an instruction I know")),
    }
}

pub fn assemble(src: &str) -> Result<Program, Vec<Diag>> {
    let mut errs = vec![];
    let mut es: Vec<Entry> = vec![];
    let mut sy = Syms { map: HashMap::new(), gp: 0 };
    let (mut data, mut loc) = (false, 0u32);
    for (n, raw) in src.lines().enumerate() {
        let line = n as u32 + 1;
        let mut l = strip_comment(raw).trim();
        let mut err = |m: String| errs.push(Diag { line, msg: m });
        while let Some(k) = l.find(':').filter(|k| !l[..*k].contains(['"', '\'', ' ', '('])) {
            es.push(Entry { item: Item::Label(l[..k].into()), line, src: 0, data, addr: 0, size: 0 });
            l = l[k + 1..].trim();
        }
        if l.is_empty() { continue; }
        let (op, rest) = l.split_once(char::is_whitespace).unwrap_or((l, ""));
        let args = split_args(rest);
        let num = |k: usize| args.get(k).and_then(|a| number(a));
        let mut push = |item| es.push(Entry { item, line, src: if loc != 0 { loc } else { line }, data, addr: 0, size: 0 });
        match op {
            ".text" => data = false,
            ".data" => data = true,
            ".globl" | ".global" | ".section" | ".option" | ".type" | ".size" => {}
            ".loc" => loc = num(0).unwrap_or(0) as u32,
            ".equ" | ".set" => match num(1) { Some(v) => { sy.map.insert(args[0].clone(), v as u32); } None => err(".equ needs a name and a number".into()) },
            ".word" => push(Item::Words(4, args)),
            ".half" | ".short" => push(Item::Words(2, args)),
            ".byte" => push(Item::Words(1, args)),
            ".space" | ".zero" => match num(0) { Some(v) if v >= 0 => push(Item::Space(v as u32)), _ => err("how many bytes?".into()) },
            ".align" | ".p2align" => match num(0) { Some(v) if (0..13).contains(&v) => push(Item::Align(1 << v)), _ => err("alignment must be 0 to 12".into()) },
            ".ascii" | ".asciz" | ".string" => {
                let t = rest.trim();
                if t.len() < 2 || !t.starts_with('"') || !t.ends_with('"') { err("expected text in \"quotes\"".into()); continue; }
                match unescape(&t[1..t.len() - 1]) { Ok(mut b) => { if op != ".ascii" { b.push(0); } push(Item::Bytes(b)) } Err(m) => err(m) }
            }
            _ if op.starts_with('.') => err(format!("`{op}` is not a directive I know")),
            _ => match expand(&op.to_lowercase(), &args) { Ok(v) => for (o, a) in v { push(Item::Ins(o, a)) }, Err(m) => err(m) },
        }
    }
    if !errs.is_empty() { return Err(errs); }
    // Lay out, growing branches that cannot reach until nothing changes.
    let is_branch = |o: &str| BRANCHES.iter().any(|b| b.0 == o);
    let mut long = vec![false; es.len()];
    let mut text_len;
    loop {
        let mut at = 0u32;
        let mut seen = HashMap::new();
        text_len = 0;
        for sec in [false, true] {
            if sec { at = (at + 15) & !15; sy.gp = at + 2048; sy.map.insert("__gp".into(), sy.gp); sy.map.insert("__data".into(), at); }
            for (i, e) in es.iter_mut().enumerate().filter(|(_, e)| e.data == sec) {
                e.addr = at;
                e.size = match &e.item {
                    Item::Ins(..) => if long[i] { 8 } else { 4 }, Item::Bytes(b) => b.len() as u32, Item::Words(k, v) => k * v.len() as u32,
                    Item::Space(n) => *n, Item::Align(n) => at.wrapping_neg() & (n - 1),
                    Item::Label(l) => { if seen.insert(l.clone(), ()).is_some() { return Err(vec![Diag { line: e.line, msg: format!("label `{l}` is defined twice") }]); } sy.map.insert(l.clone(), at); 0 }
                };
                at += e.size;
            }
            if !sec { text_len = at; }
        }
        sy.map.insert("__end".into(), (at + 3) & !3);
        let mut changed = false;
        for (i, e) in es.iter().enumerate() {
            if let Item::Ins(o, a) = &e.item {
                if is_branch(o) && a.len() == 3 && !long[i] {
                    if let Ok(t) = sy.value(&a[2]) { let d = t - e.addr as i64; if !(-4096..4096).contains(&d) { long[i] = true; changed = true; } }
                }
            }
        }
        if !changed { break; }
    }
    let mut p = Program { text_len, ..Default::default() };
    for (i, e) in es.iter().enumerate() {
        let mut out: Vec<u8> = vec![];
        let r: Result<(), String> = (|| {
            match &e.item {
                Item::Ins(o, a) => {
                    if e.addr & 3 != 0 { return Err("instruction is not on a 4-byte boundary".into()); }
                    if long[i] {
                        let k = BRANCHES.iter().position(|b| b.0 == o).unwrap() ^ 1; // the opposite test, hopping over a long jump
                        out.extend(encode(BRANCHES[k].0, &[a[0].clone(), a[1].clone(), (e.addr + 8).to_string()], e.addr, &sy)?.to_le_bytes());
                        out.extend(encode("jal", &["zero".into(), a[2].clone()], e.addr + 4, &sy)?.to_le_bytes());
                    } else { out.extend(encode(o, a, e.addr, &sy)?.to_le_bytes()); }
                    if !e.data { p.lines.push((e.addr, e.src)); }
                }
                Item::Bytes(b) => out.extend(b),
                Item::Words(k, v) => for a in v {
                    let x = sy.value(a)?;
                    if (*k < 4 && (x < -(1 << (8 * k - 1)) || x >= 1 << (8 * k))) || x > u32::MAX as i64 || x < i32::MIN as i64 { return Err(format!("{x} does not fit in {k} byte{}", if *k == 1 { "" } else { "s" })); }
                    out.extend(&(x as u32).to_le_bytes()[..*k as usize]);
                },
                Item::Space(_) | Item::Align(_) => out.resize(e.size as usize, 0),
                Item::Label(_) => {}
            }
            Ok(())
        })();
        if let Err(msg) = r { errs.push(Diag { line: e.line, msg }); }
        let end = (e.addr + e.size) as usize;
        if end > p.image.len() { p.image.resize(end, 0); }
        if out.len() == e.size as usize { p.image[e.addr as usize..end].copy_from_slice(&out); }
    }
    if !errs.is_empty() { return Err(errs); }
    if p.image.len() > crate::world::RAM_WORDS * 4 - 2048 { return Err(vec![Diag { line: 1, msg: format!("program needs {} bytes; there are 128 KB, minus some for the stack", p.image.len()) }]); }
    p.lines.sort();
    p.symbols = sy.map.into_iter().filter(|(k, _)| !k.starts_with("__") && !k.starts_with('.')).collect();
    p.symbols.sort_by(|a, b| (a.1, &a.0).cmp(&(b.1, &b.0)));
    Ok(p)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn far_branches_are_stretched() {
        let src = format!("beq a0, a1, far\n{}far: ret\n", "nop\n".repeat(3000));
        let p = assemble(&src).unwrap();
        assert_eq!(p.image.len(), 4 * (3000 + 2 + 1));
        assert_eq!(p.image[0] >> 7 | (p.image[1] & 15) << 1, 8); // bne +8
    }
    #[test]
    fn errors_name_the_line() {
        let e = assemble("nop\naddi a0, a0, 5000\nfoo a1\n").unwrap_err();
        assert!(e.iter().any(|d| d.line == 2 || d.line == 3));
    }
}
