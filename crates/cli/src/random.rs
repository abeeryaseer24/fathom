//! Random programs that try hard to upset the pipeline: few registers, so nearly every instruction
//! depends on a recent one, plus traps, odd addresses, self-modifying code and interrupts.
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u32 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; (self.0 >> 16) as u32 }
    pub fn below(&mut self, n: u32) -> u32 { self.next() % n }
    fn pick(&mut self, l: &[u32]) -> u32 { l[self.below(l.len() as u32) as usize] }
}
pub fn r(f7: u32, rs2: u32, rs1: u32, f3: u32, rd: u32, op: u32) -> u32 { f7 << 25 | rs2 << 20 | rs1 << 15 | f3 << 12 | rd << 7 | op }
pub fn i(imm: i32, rs1: u32, f3: u32, rd: u32, op: u32) -> u32 { (imm as u32) << 20 | rs1 << 15 | f3 << 12 | rd << 7 | op }
pub fn s(imm: i32, rs2: u32, rs1: u32, f3: u32) -> u32 { let m = imm as u32; (m >> 5 & 127) << 25 | rs2 << 20 | rs1 << 15 | f3 << 12 | (m & 31) << 7 | 0x23 }
pub fn b(off: i32, rs2: u32, rs1: u32, f3: u32) -> u32 { let m = off as u32; (m >> 12 & 1) << 31 | (m >> 5 & 63) << 25 | rs2 << 20 | rs1 << 15 | f3 << 12 | (m >> 1 & 15) << 8 | (m >> 11 & 1) << 7 | 0x63 }
pub fn j(off: i32, rd: u32) -> u32 { let m = off as u32; (m >> 20 & 1) << 31 | (m >> 1 & 1023) << 21 | (m >> 11 & 1) << 20 | (m >> 12 & 255) << 12 | rd << 7 | 0x6f }
const LUI: u32 = 0x37;
const AUIPC: u32 = 0x17;

/// `irq`: also use interrupts and timing, which the one-instruction-at-a-time reference cannot follow.
pub fn program(seed: u64, irq: bool) -> Vec<u32> {
    let mut g = Rng(seed.wrapping_mul(0x9E3779B97F4A7C15) | 1);
    let mut p = vec![j(4 * 24, 0)];
    // Trap handler at 4: exceptions skip the instruction, interrupts re-arm the timer and clear the key.
    // It keeps x30 and x31 safe in words 20 and 21.
    p.extend([s(80, 30, 0, 2), i(0x342, 0, 2, 30, 0x73), b(24, 0, 30, 4), i(0x341, 0, 2, 30, 0x73), i(4, 30, 0, 30, 0x13), i(0x341, 30, 1, 0, 0x73), i(80, 0, 2, 30, 3), i(0x302, 0, 0, 0, 0x73)]);
    p.extend([s(84, 31, 0, 2), 31 << 7 | 0x2000_0000 | LUI, i(0, 31, 2, 30, 3), i(61, 30, 0, 30, 0x13), s(4, 30, 31, 2), s(12, 0, 31, 2), i(84, 0, 2, 31, 3), i(80, 0, 2, 30, 3), i(0x302, 0, 0, 0, 0x73)]);
    while p.len() < 24 { p.push(0x13); }
    p.extend([i(4, 0, 0, 30, 0x13), i(0x305, 30, 1, 0, 0x73)]);
    p.extend([29 << 7 | 0x1_0000 | LUI, 28 << 7 | 0x1000_0000 | LUI, i(3, 0, 0, 27, 0x13)]);
    if irq { p.extend([i(0x7ff, 0, 0, 30, 0x13), i(1, 30, 0, 30, 0x13), i(0x80, 30, 6, 30, 0x13), i(0x304, 30, 1, 0, 0x73), i(0x300, 8, 6, 0, 0x73)]); }
    let regs: Vec<u32> = if g.below(3) == 0 { (1..27).collect() } else { let k = g.below(20) + 1; (k..k + 5).chain([0]).collect() };
    for &x in &regs { if x != 0 { p.push(g.next() & 0xfffff000 | x << 7 | LUI); p.push(i(g.next() as i32 >> 20, x, 0, x, 0x13)); } }
    let top = p.len();
    let mut starts = vec![];
    let mut jumps: Vec<(usize, usize, usize, u32, u32, u32, u32, i32)> = vec![]; // place, item, items ahead, kind, a, c, f3/rd, odd offset
    let n = 200 + g.below(900) as usize;
    while p.len() < top + n {
        starts.push(p.len());
        let item = starts.len() - 1;
        let (rd, a, c) = (g.pick(&regs), g.pick(&regs), g.pick(&regs));
        let imm = match g.below(4) { 0 => g.below(16) as i32 - 8, _ => g.next() as i32 >> 20 };
        match g.below(if irq { 30 } else { 28 }) {
            0..=5 => { let f3 = g.below(8); let alt = (f3 == 0 || f3 == 5) && g.below(2) == 1; p.push(r((alt as u32) << 5, c, a, f3, rd, 0x33)); }
            6..=10 => {
                let f3 = g.below(8);
                let v = match f3 { 1 => (imm & 31) as i32, 5 => imm & 31 | if g.below(2) == 1 { 0x400 } else { 0 }, _ => imm };
                p.push(i(v, a, f3, rd, 0x13));
            }
            11 => p.push(g.next() & 0xfffff000 | rd << 7 | if g.below(2) == 0 { LUI } else { AUIPC }),
            12..=16 => {
                let f3 = g.pick(&[0, 1, 2, 2, 2, 4, 5]);
                let mut v = imm;
                if g.below(12) != 0 { v &= match f3 & 3 { 0 => !0, 1 => !1, _ => !3 }; }
                p.push(i(v, if g.below(10) == 0 { 28 } else { 29 }, f3, rd, 3));
            }
            17..=20 => {
                let f3 = g.below(3);
                let mut v = imm;
                if g.below(12) != 0 { v &= match f3 { 0 => !0, 1 => !1, _ => !3 }; }
                let base = if g.below(10) == 0 { 28 } else { 29 };
                if base == 28 { v &= 0x7ff; }
                p.push(s(v, c, base, f3));
            }
            21..=23 => { let f3 = g.pick(&[0, 1, 4, 5, 6, 7]); jumps.push((p.len(), item, 1 + g.below(6) as usize, 0, a, c, f3, if g.below(25) == 0 { 2 } else { 0 })); p.push(0); }
            24 => { jumps.push((p.len(), item, 1 + g.below(5) as usize, 1, 0, 0, rd, if g.below(12) == 0 { 2 } else { 0 })); p.push(0); }
            25 => { // jump through a register
                p.push(30 << 7 | AUIPC);
                for _ in 0..g.below(3) { p.push(i(1, a, 0, rd, 0x13)); }
                jumps.push((p.len(), item, 1 + g.below(4) as usize, 2, 0, 0, rd, g.pick(&[0, 0, 0, 1, 2]) as i32));
                p.push(0);
            }
            26 => match g.below(6) {
                0 => p.push(i(g.pick(&[0x340, 0x341, 0x342, 0x343]) as i32, a, 1 + g.below(3) | g.below(2) << 2, rd, 0x73)),
                1 => p.push(i(g.pick(&[0x300, 0x301, 0x305, 0xf14, 0x340, 0x342, 0x343]) as i32, 0, 2, rd, 0x73)),
                2 => p.push(0x73),
                3 => p.push(0x100073),
                4 => p.push(match g.below(5) { 0 => 0, 1 => !0, 2 => i(0x7c0, a, 1, rd, 0x73), 3 => i(0xf14, 5, 1, rd, 0x73), _ => r(1, c, a, 0, rd, 0x33) }),
                _ => { // mret used as a jump
                    if irq { p.push(0x13); } else {
                        p.extend([30 << 7 | AUIPC, i(20, 30, 0, 30, 0x13), i(0x341, 30, 1, 0, 0x73), 0x30200073, 0x13]);
                    }
                }
            },
            27 => match g.below(4) {
                0 => p.push(0x0ff0000f),
                1 => p.push(0x10500073),
                _ => { // overwrite an instruction just ahead, then fence.i
                    let new = i(imm, a, 0, rd, 0x13);
                    let lo = (new as i32) << 20 >> 20;
                    p.extend([30 << 7 | AUIPC, new.wrapping_sub(lo as u32) & 0xfffff000 | 31 << 7 | LUI, i(lo, 31, 0, 31, 0x13), s(20, 31, 30, 2), 0x100f, 0x13]);
                }
            },
            28 => p.extend([31 << 7 | 0x2000_0000 | LUI, i(4 * g.below(8) as i32, 31, 2, rd, 3)]),
            _ => p.extend([31 << 7 | 0x2000_0000 | LUI, s(16, a, 31, g.below(3))]),
        }
    }
    for _ in 0..8 { starts.push(p.len()); p.push(0x13); }
    // Jumps only ever land on the first instruction of a pattern.
    for (at, item, ahead, kind, a, c, k, odd) in jumps {
        let to = starts[item + ahead];
        p[at] = match kind {
            0 => b(4 * (to - at) as i32 + odd, c, a, k),
            1 => j(4 * (to - at) as i32 + odd, k),
            _ => i(4 * (to - starts[item]) as i32 + odd, 30, 0, k, 0x67),
        };
    }
    p.push(i(-1, 27, 0, 27, 0x13));
    p.push(b(8, 0, 27, 0));
    let here = p.len();
    p.push(j(4 * (top as i32 - here as i32), 0));
    if irq { p.push(i(0x300, 8, 7, 0, 0x73)); }
    p.extend([31 << 7 | 0x2000_0000 | LUI, i(1, 0, 0, 30, 0x13), s(0x1c, 30, 31, 2), j(0, 0)]);
    p
}
