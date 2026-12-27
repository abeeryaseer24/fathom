//! The fast simulator. It keeps every flip-flop of the Verilog as a plain integer,
//! so its state can be copied into the gate-level simulator at any clock cycle.
use crate::world::{Inputs, Outputs};

pub mod ctl {
    pub const ILLEGAL: u32 = 1;
    pub const MRET: u32 = 1 << 1;
    pub const EBREAK: u32 = 1 << 2;
    pub const ECALL: u32 = 1 << 3;
    pub const CSR: u32 = 1 << 4;
    pub const JALR: u32 = 1 << 5;
    pub const JAL: u32 = 1 << 6;
    pub const BRANCH: u32 = 1 << 7;
    pub const STORE: u32 = 1 << 8;
    pub const LOAD: u32 = 1 << 9;
    pub const WEN: u32 = 1 << 10;
    // 11..13 funct3, 14..15 b_sel, 16..17 a_sel, 18..21 alu_op, 22 fence.i
    pub const FENCEI: u32 = 1 << 22;
}
use ctl::*;

macro_rules! regs {
    ($($name:ident : $w:expr, $path:expr;)*) => {
        #[derive(Clone, Debug, PartialEq, Eq, Default)]
        pub struct Core { pub x: [u32; 32], $(pub $name: u32,)* }
        /// Register name in the Verilog, and its width. Registers x1..x31 follow at the end.
        pub const REGS: &[(&str, u32)] = &[$(($path, $w),)*];
        impl Core {
            pub fn get(&self, i: usize) -> u32 { let v = [$(self.$name,)*]; if i < v.len() { v[i] } else { self.x[i - v.len() + 1] } }
            pub fn set(&mut self, i: usize, val: u32) {
                let mut k = 0;
                $( if k == i { self.$name = val; return; } k += 1; )*
                self.x[i - k + 1] = val;
            }
        }
    };
}
regs! {
    pc: 32, "u_fetch.pc";
    id_valid: 1, "u_if_id.id_valid"; id_pc: 32, "u_if_id.id_pc"; id_instr: 32, "u_if_id.id_instr";
    ex_valid: 1, "u_id_ex.ex_valid"; ex_pc: 32, "u_id_ex.ex_pc"; ex_a: 32, "u_id_ex.ex_a"; ex_b: 32, "u_id_ex.ex_b";
    ex_imm: 32, "u_id_ex.ex_imm"; ex_rs1: 5, "u_id_ex.ex_rs1"; ex_rs2: 5, "u_id_ex.ex_rs2"; ex_rd: 5, "u_id_ex.ex_rd";
    ex_ctl: 23, "u_id_ex.ex_ctl";
    mem_valid: 1, "u_ex_mem.mem_valid"; mem_wen: 1, "u_ex_mem.mem_wen"; mem_is_load: 1, "u_ex_mem.mem_is_load";
    mem_pc: 32, "u_ex_mem.mem_pc"; mem_result: 32, "u_ex_mem.mem_result"; mem_rd: 5, "u_ex_mem.mem_rd"; mem_funct3: 3, "u_ex_mem.mem_funct3";
    wb_valid: 1, "u_mem_wb.wb_valid"; wb_wen: 1, "u_mem_wb.wb_wen"; wb_pc: 32, "u_mem_wb.wb_pc"; wb_data: 32, "u_mem_wb.wb_data"; wb_rd: 5, "u_mem_wb.wb_rd";
    mie: 1, "u_csr.mie"; mpie: 1, "u_csr.mpie"; mtie: 1, "u_csr.mtie"; meie: 1, "u_csr.meie";
    mtvec: 32, "u_csr.mtvec"; mscratch: 32, "u_csr.mscratch"; mepc: 32, "u_csr.mepc"; mcause: 5, "u_csr.mcause"; mtval: 32, "u_csr.mtval";
    mtime: 32, "u_io.mtime"; mtimecmp: 32, "u_io.mtimecmp"; btn: 16, "u_io.btn"; frame: 16, "u_io.frame"; key: 8, "u_io.key"; key_ready: 1, "u_io.key_ready";
    video_page: 1, "u_io.video_page"; io_rsel: 1, "u_io.rsel"; io_rdata: 32, "u_io.rdata";
}
pub const NREGS: usize = REGS.len() + 31;
pub fn reg_name(i: usize) -> (String, u32) {
    if i < REGS.len() { (REGS[i].0.to_string(), REGS[i].1) } else { (format!("u_regfile.x[{}].r", i - REGS.len() + 1), 32) }
}

const USE1: u32 = 1 << 30;
const USE2: u32 = 1 << 31;

/// Instruction bits -> (control bits + USE flags, immediate).
pub fn decode(ins: u32) -> (u32, u32) {
    let f3 = ins >> 12 & 7;
    let f7 = ins >> 25;
    let i_imm = (ins as i32 >> 20) as u32;
    let base = |sel_a: u32, sel_b: u32| sel_a << 16 | sel_b << 14 | f3 << 11;
    let bad = (ILLEGAL | base(0, 1), i_imm);
    let shift = f3 == 1 || f3 == 5;
    let sys = |flag| (flag | base(0, 1), i_imm);
    match ins & 0x7f {
        0x37 => (WEN | base(2, 1), ins & 0xffff_f000),
        0x17 => (WEN | base(1, 1), ins & 0xffff_f000),
        0x6f => {
            let imm = (ins as i32 >> 31) as u32 & 0xfff0_0000 | ins & 0xf_f000 | ins >> 9 & 0x800 | ins >> 20 & 0x7fe;
            (WEN | JAL | base(1, 2), imm)
        }
        0x67 if f3 == 0 => (WEN | JALR | USE1 | base(1, 2), i_imm),
        0x63 => {
            let imm = (ins as i32 >> 31) as u32 & 0xffff_f000 | ins << 4 & 0x800 | ins >> 20 & 0x7e0 | ins >> 7 & 0x1e;
            if f3 >> 1 == 1 { (ILLEGAL | base(0, 1), imm) } else { (BRANCH | USE1 | USE2 | base(0, 1), imm) }
        }
        0x03 if f3 != 3 && f3 < 6 => (LOAD | WEN | USE1 | base(0, 1), i_imm),
        0x23 => {
            let imm = (ins as i32 >> 25 << 5) as u32 | ins >> 7 & 0x1f;
            if f3 > 2 { (ILLEGAL | base(0, 1), imm) } else { (STORE | USE1 | USE2 | base(0, 1), imm) }
        }
        0x13 if !shift || f7 == 0 || (f7 == 0x20 && f3 == 5) => {
            let alt = (f3 == 5) as u32 & ins >> 30;
            (WEN | USE1 | base(0, 1) | (alt << 3 | f3) << 18, i_imm)
        }
        0x33 if f7 == 0 || (f7 == 0x20 && (f3 == 0 || f3 == 5)) =>
            (WEN | USE1 | USE2 | base(0, 0) | ((ins >> 30 & 1) << 3 | f3) << 18, i_imm),
        0x0f if f3 == 0 => (base(0, 1), i_imm),
        0x0f if f3 == 1 => (FENCEI | base(1, 2), i_imm),
        0x73 if f3 & 3 != 0 => (CSR | WEN | if f3 & 4 == 0 { USE1 } else { 0 } | base(0, 1), i_imm),
        0x73 => match ins {
            0x0000_0073 => sys(ECALL),
            0x0010_0073 => sys(EBREAK),
            0x3020_0073 => sys(MRET),
            0x1050_0073 => sys(0),
            _ => bad,
        },
        _ => bad,
    }
}

#[inline(always)]
pub fn alu(op: u32, a: u32, b: u32) -> u32 {
    match op & 7 {
        0 => if op & 8 != 0 { a.wrapping_sub(b) } else { a.wrapping_add(b) },
        1 => a << (b & 31),
        2 => ((a as i32) < b as i32) as u32,
        3 => (a < b) as u32,
        4 => a ^ b,
        5 => if op & 8 != 0 { (a as i32 >> (b & 31)) as u32 } else { a >> (b & 31) },
        6 => a | b,
        _ => a & b,
    }
}

impl Core {
    pub fn new() -> Self { Self::default() }

    fn csr_read(&self, addr: u32) -> Option<u32> {
        Some(match addr {
            0x300 => 0x1800 | self.mpie << 7 | self.mie << 3,
            0x301 => 0x4000_0100,
            0x304 => self.meie << 11 | self.mtie << 7,
            0x305 => self.mtvec,
            0x340 => self.mscratch,
            0x341 => self.mepc,
            0x342 => (self.mcause >> 4) << 31 | self.mcause & 15,
            0x343 => self.mtval,
            0x344 => self.key_ready << 11 | self.irq_timer() << 7,
            0xf11..=0xf14 => 0,
            _ => return None,
        })
    }
    #[inline] fn irq_timer(&self) -> u32 { (self.mtime.wrapping_sub(self.mtimecmp) >> 31) ^ 1 }

    /// One clock cycle: work out the outputs, then update every register at once.
    #[inline]
    pub fn step(&mut self, i: &Inputs, dc: &mut DecodeCache) -> Outputs {
        let c = self.ex_ctl;
        // Forwarding
        let fwd = |r: u32, v: u32| {
            if r == 0 { v }
            else if self.mem_valid & self.mem_wen != 0 && self.mem_rd == r { self.mem_result }
            else if self.wb_valid & self.wb_wen != 0 && self.wb_rd == r { self.wb_data }
            else { v }
        };
        let fa = fwd(self.ex_rs1, self.ex_a);
        let fb = fwd(self.ex_rs2, self.ex_b);
        let a = match c >> 16 & 3 { 0 => fa, 1 => self.ex_pc, _ => 0 };
        let b = match c >> 14 & 3 { 0 => fb, 1 => self.ex_imm, _ => 4 };
        let op = c >> 18 & 15;
        let f3 = c >> 11 & 7;
        let y = alu(op, a, b);
        // `sum` is the raw adder output; it only differs from a+b when the ALU subtracts.
        let sum = if op & 8 != 0 || op & 6 == 2 { a.wrapping_sub(b) } else { a.wrapping_add(b) };

        let taken = if c & BRANCH != 0 {
            let r = match f3 >> 1 { 0 | 1 => fa == fb, 2 => (fa as i32) < fb as i32, _ => fa < fb };
            r ^ (f3 & 1 != 0)
        } else { c & (JAL | JALR) != 0 };
        let target = if c & JALR != 0 { fa.wrapping_add(self.ex_imm) & !1 } else { self.ex_pc.wrapping_add(self.ex_imm) };

        let ex = self.ex_valid != 0;
        let misal = match f3 & 3 { 1 => sum & 1 != 0, 2 => sum & 3 != 0, _ => false };
        let bad_mem = c & (LOAD | STORE) != 0 && misal;
        let bad_jump = taken && target & 2 != 0;
        let take_key = self.mie & self.meie & self.key_ready != 0;
        let take_timer = !take_key && self.mie & self.mtie != 0 && self.irq_timer() != 0;
        let irq = take_key || take_timer;

        let mut csr_val = 0;
        let mut csr_new = None;
        let mut csr_bad = false;
        if c & CSR != 0 {
            let addr = self.ex_imm & 0xfff;
            let src = if f3 & 4 != 0 { self.ex_rs1 } else { fa };
            let writes = f3 & 3 == 1 || self.ex_rs1 != 0;
            match self.csr_read(addr) {
                Some(v) if !(writes && addr >> 10 == 3) => {
                    csr_val = v;
                    if writes { csr_new = Some((addr, match f3 & 3 { 1 => src, 2 => v | src, _ => v & !src })); }
                }
                Some(v) => { csr_val = v; csr_bad = true; }
                None => csr_bad = true,
            }
        }
        let bad_ins = c & ILLEGAL != 0 || csr_bad;
        let trap = ex && (irq || bad_ins || c & (ECALL | EBREAK) != 0 || bad_jump || bad_mem);
        let commit = ex && !trap;
        let redirect = ex && (trap || taken || c & (MRET | FENCEI) != 0);

        // Decode
        let ins = self.id_instr;
        let (dctl, imm) = dc.get(self.id_pc, ins);
        let (rs1, rs2) = (ins >> 15 & 31, ins >> 20 & 31);
        let stall = self.id_valid != 0 && ex && c & LOAD != 0 && self.ex_rd != 0
            && ((dctl & USE1 != 0 && rs1 == self.ex_rd) || (dctl & USE2 != 0 && rs2 == self.ex_rd));

        let next_pc = if i.rst { 0 }
            else if redirect {
                if trap { self.mtvec } else if c & MRET != 0 { self.mepc } else if c & FENCEI != 0 { sum } else { target }
            } else if stall { self.pc } else { self.pc.wrapping_add(4) };

        let store = commit && c & STORE != 0;
        let o = Outputs {
            iaddr: next_pc,
            den: commit && c & (LOAD | STORE) != 0,
            daddr: sum,
            wdata: match f3 & 3 { 0 => (fb & 0xff) * 0x0101_0101, 1 => (fb & 0xffff) * 0x1_0001, _ => fb },
            wstrb: if !store { 0 } else { match f3 & 3 { 0 => 1 << (sum & 3), 1 => if sum & 2 != 0 { 12 } else { 3 }, _ => 15 } },
            page: self.video_page != 0,
            wb_valid: self.wb_valid != 0, wb_wen: self.wb_wen != 0, wb_pc: self.wb_pc, wb_rd: self.wb_rd as u8, wb_data: self.wb_data,
        };

        // ---- clock edge, last stage first so nothing is overwritten before it is used
        if self.wb_valid & self.wb_wen != 0 && self.wb_rd != 0 { self.x[self.wb_rd as usize] = self.wb_data; }

        let word = if self.io_rsel != 0 { self.io_rdata } else { i.drdata };
        self.wb_data = if self.mem_is_load != 0 {
            let s = word >> (8 * (self.mem_result & 3 & if self.mem_funct3 & 3 == 1 { 2 } else { 3 }));
            match self.mem_funct3 { 0 => s as i8 as u32, 1 => s as i16 as u32, 4 => s & 0xff, 5 => s & 0xffff, _ => word }
        } else { self.mem_result };
        self.wb_valid = self.mem_valid & !(i.rst as u32) & 1;
        self.wb_wen = self.mem_wen;
        self.wb_pc = self.mem_pc;
        self.wb_rd = self.mem_rd;

        self.mem_result = if c & CSR != 0 { csr_val } else { y };
        self.mem_valid = (commit && !i.rst) as u32;
        self.mem_wen = (c & WEN != 0) as u32;
        self.mem_is_load = (c & LOAD != 0) as u32;
        self.mem_pc = self.ex_pc;
        self.mem_rd = self.ex_rd;
        self.mem_funct3 = f3;

        // on-chip devices
        let sel = o.den && sum >> 28 == 2;
        let we = sel && o.wstrb == 15;
        let reg = sum >> 2 & 7;
        self.io_rdata = match reg {
            0 => self.mtime, 1 => self.mtimecmp, 2 => self.btn, 3 => self.key_ready << 8 | self.key,
            4 => self.video_page, 6 => self.frame, _ => 0,
        };
        self.io_rsel = (sel && !i.rst) as u32;
        self.btn = i.buttons as u32;
        if i.rst {
            self.mtime = 0; self.mtimecmp = 0; self.frame = 0; self.key = 0; self.key_ready = 0; self.video_page = 0;
        } else {
            self.mtime = self.mtime.wrapping_add(1);
            if i.frame_tick { self.frame = self.frame + 1 & 0xffff; }
            if we && reg == 1 { self.mtimecmp = o.wdata; }
            if we && reg == 4 { self.video_page = o.wdata & 1; }
            if i.key_strobe { self.key = i.key_code as u32; self.key_ready = 1; }
            else if we && reg == 3 { self.key_ready = 0; }
        }

        if i.rst {
            self.mie = 0; self.mpie = 0; self.mtie = 0; self.meie = 0;
            self.mtvec = 0; self.mscratch = 0; self.mepc = 0; self.mcause = 0; self.mtval = 0;
        } else if trap {
            self.mepc = self.ex_pc;
            (self.mcause, self.mtval) = if take_key { (0x1b, 0) } else if take_timer { (0x17, 0) }
                else if bad_ins { (2, 0) } else if c & ECALL != 0 { (11, 0) } else if c & EBREAK != 0 { (3, self.ex_pc) }
                else if bad_jump { (0, target) } else if c & LOAD != 0 { (4, sum) } else { (6, sum) };
            self.mpie = self.mie;
            self.mie = 0;
        } else if commit && c & MRET != 0 {
            self.mie = self.mpie;
            self.mpie = 1;
        } else if let (true, Some((addr, v))) = (commit, csr_new) {
            match addr {
                0x300 => { self.mie = v >> 3 & 1; self.mpie = v >> 7 & 1; }
                0x304 => { self.mtie = v >> 7 & 1; self.meie = v >> 11 & 1; }
                0x305 => self.mtvec = v & !3,
                0x340 => self.mscratch = v,
                0x341 => self.mepc = v & !3,
                0x342 => self.mcause = v >> 31 << 4 | v & 15,
                0x343 => self.mtval = v,
                _ => {}
            }
        }

        // Decode -> Execute. The register file already holds this cycle's write (the bypass).
        self.ex_a = self.x[rs1 as usize];
        self.ex_b = self.x[rs2 as usize];
        self.ex_valid = (self.id_valid != 0 && !stall && !redirect && !i.rst) as u32;
        self.ex_pc = self.id_pc;
        self.ex_imm = imm;
        self.ex_rs1 = rs1;
        self.ex_rs2 = rs2;
        self.ex_rd = ins >> 7 & 31;
        self.ex_ctl = dctl & 0x7f_ffff;

        // Fetch -> Decode
        if i.rst || redirect { self.id_valid = 0; } else if !stall { self.id_valid = 1; }
        if !stall || redirect { self.id_pc = self.pc; self.id_instr = i.irdata; }
        self.pc = next_pc;
        o
    }
}

/// Remembers decoded instructions so the fast simulator does not redo the work.
#[derive(Clone)]
pub struct DecodeCache(Vec<(u32, u32, u32)>);
impl DecodeCache {
    pub fn new() -> Self { let (c, i) = decode(0); DecodeCache(vec![(0, c, i); 4096]) }
    #[inline(always)]
    fn get(&mut self, pc: u32, ins: u32) -> (u32, u32) {
        let e = &mut self.0[(pc >> 2 & 4095) as usize];
        if e.0 != ins { let (c, i) = decode(ins); *e = (ins, c, i); }
        (e.1, e.2)
    }
}
impl Default for DecodeCache { fn default() -> Self { Self::new() } }
