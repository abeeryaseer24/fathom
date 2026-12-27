//! The reference: runs one whole instruction at a time with no pipeline, written straight from the
//! RISC-V manual. It shares no code with the fast simulator, so the two can catch each other's mistakes.
use crate::world::{Inputs, Outputs, World};

pub struct Iss { pub x: [u32; 32], pub pc: u32, pub csr: std::collections::BTreeMap<u32, u32> }

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub struct Retired { pub pc: u32, pub rd: u8, pub val: u32 }

fn bits(v: u32, hi: u32, lo: u32) -> u32 { (v >> lo) & ((1u64 << (hi - lo + 1)) - 1) as u32 }
fn sext(v: u32, n: u32) -> u32 { ((v << (32 - n)) as i32 >> (32 - n)) as u32 }

impl Iss {
    pub fn new() -> Self {
        let csr = [0x300, 0x304, 0x305, 0x340, 0x341, 0x342, 0x343, 0x344, 0xf11, 0xf12, 0xf13, 0xf14].iter().map(|k| (*k, 0)).chain([(0x301, 0x4000_0100)]).collect();
        Iss { x: [0; 32], pc: 0, csr }
    }

    fn trap(&mut self, cause: u32, tval: u32) -> Option<Retired> {
        self.csr.insert(0x341, self.pc);
        self.csr.insert(0x342, cause);
        self.csr.insert(0x343, tval);
        let s = self.csr[&0x300];
        self.csr.insert(0x300, if s & 8 != 0 { 0x80 } else { 0 });
        self.pc = self.csr[&0x305];
        None
    }

    /// Execute one instruction. Returns what it wrote, or None if it trapped.
    pub fn step(&mut self, w: &mut World) -> Option<Retired> {
        let i = w.read(self.pc);
        let (rd, f3, r1, r2, f7) = (bits(i, 11, 7) as usize, bits(i, 14, 12), bits(i, 19, 15) as usize, bits(i, 24, 20) as usize, bits(i, 31, 25));
        let (a, b) = (self.x[r1], self.x[r2]);
        let imm_i = sext(bits(i, 31, 20), 12);
        let imm_s = sext(bits(i, 31, 25) << 5 | bits(i, 11, 7), 12);
        let imm_b = sext(bits(i, 31, 31) << 12 | bits(i, 7, 7) << 11 | bits(i, 30, 25) << 5 | bits(i, 11, 8) << 1, 13);
        let imm_j = sext(bits(i, 31, 31) << 20 | bits(i, 19, 12) << 12 | bits(i, 20, 20) << 11 | bits(i, 30, 21) << 1, 21);
        let mut next = self.pc.wrapping_add(4);
        let mut out = None;
        match bits(i, 6, 0) {
            0b0110111 => out = Some(i & 0xfffff000),
            0b0010111 => out = Some(self.pc.wrapping_add(i & 0xfffff000)),
            0b1101111 => { out = Some(next); next = self.pc.wrapping_add(imm_j); }
            0b1100111 if f3 == 0 => { out = Some(next); next = a.wrapping_add(imm_i) & 0xfffffffe; }
            0b1100011 => {
                let t = match f3 { 0 => a == b, 1 => a != b, 4 => (a as i32) < (b as i32), 5 => (a as i32) >= (b as i32), 6 => a < b, 7 => a >= b, _ => return self.trap(2, 0) };
                if t { next = self.pc.wrapping_add(imm_b); }
            }
            0b0000011 => {
                let ad = a.wrapping_add(imm_i);
                let byte = |k: u32| w.peek8(ad.wrapping_add(k)) as u32;
                out = Some(match f3 {
                    0 => sext(byte(0), 8),
                    4 => byte(0),
                    1 | 5 => { if ad % 2 != 0 { return self.trap(4, ad); } let h = byte(0) | byte(1) << 8; if f3 == 1 { sext(h, 16) } else { h } }
                    2 => { if ad % 4 != 0 { return self.trap(4, ad); } byte(0) | byte(1) << 8 | byte(2) << 16 | byte(3) << 24 }
                    _ => return self.trap(2, 0),
                });
            }
            0b0100011 => {
                let ad = a.wrapping_add(imm_s);
                let (size, strb) = match f3 { 0 => (1, 1), 1 => (2, 3), 2 => (4, 15), _ => return self.trap(2, 0) };
                if ad % size != 0 { return self.trap(6, ad); }
                let o = Outputs { den: true, daddr: ad, wdata: b << (8 * (ad % 4)), wstrb: strb << (ad % 4), iaddr: u32::MAX, ..Default::default() };
                w.edge(&Inputs::default(), &o, self.pc);
            }
            0b0010011 => out = Some(match (f3, f7) {
                (0, _) => a.wrapping_add(imm_i),
                (2, _) => ((a as i32) < (imm_i as i32)) as u32,
                (3, _) => (a < imm_i) as u32,
                (4, _) => a ^ imm_i, (6, _) => a | imm_i, (7, _) => a & imm_i,
                (1, 0) => a.wrapping_mul(1 << r2),
                (5, 0) => (a as u64 / (1u64 << r2)) as u32,
                (5, 0x20) => (a as i32 as i64).div_euclid(1i64 << r2) as u32,
                _ => return self.trap(2, 0),
            }),
            0b0110011 => { let s = b % 32; out = Some(match (f3, f7) {
                (0, 0) => a.wrapping_add(b), (0, 0x20) => a.wrapping_sub(b),
                (1, 0) => a.wrapping_mul(1 << s),
                (2, 0) => ((a as i32) < (b as i32)) as u32, (3, 0) => (a < b) as u32,
                (4, 0) => a ^ b, (6, 0) => a | b, (7, 0) => a & b,
                (5, 0) => (a as u64 / (1u64 << s)) as u32,
                (5, 0x20) => (a as i32 as i64).div_euclid(1i64 << s) as u32,
                _ => return self.trap(2, 0),
            }) }
            0b0001111 if f3 < 2 => {}
            0b1110011 if f3 == 0 => match i {
                0x00000073 => return self.trap(11, 0),
                0x00100073 => return self.trap(3, self.pc),
                0x30200073 => { next = self.csr[&0x341]; let s = self.csr[&0x300]; self.csr.insert(0x300, 0x80 | (s >> 4 & 8)); }
                0x10500073 => {}
                _ => return self.trap(2, 0),
            },
            0b1110011 if f3 != 4 => {
                let n = bits(i, 31, 20);
                let src = if f3 >= 5 { r1 as u32 } else { a };
                let writes = f3 % 4 == 1 || r1 != 0;
                let Some(&old) = self.csr.get(&n) else { return self.trap(2, 0) };
                if writes && n >= 0xc00 { return self.trap(2, 0); }
                let old = match n { 0x300 => old | 0x1800, 0x344 => 0x80, _ => old }; // timer always pending in these tests
                if writes {
                    let v = match f3 % 4 { 1 => src, 2 => old | src, _ => old & !src };
                    let mask = match n { 0x300 => 0x88, 0x301 | 0x344 => 0, 0x304 => 0x880, 0x305 | 0x341 => !3, 0x342 => 0x8000000f, _ => !0 };
                    if mask != 0 { self.csr.insert(n, v & mask); }
                }
                out = Some(old);
            }
            _ => return self.trap(2, 0),
        }
        if next % 4 != 0 { return self.trap(0, next); }
        let r = Retired { pc: self.pc, rd: if out.is_some() { rd as u8 } else { 0 }, val: if rd == 0 { 0 } else { out.unwrap_or(0) } };
        if let (Some(v), true) = (out, rd != 0) { self.x[rd] = v; }
        self.pc = next;
        Some(r)
    }
}
impl Default for Iss { fn default() -> Self { Self::new() } }
