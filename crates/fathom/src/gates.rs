//! The gate-level simulator: every logic cell and flip-flop that Yosys made from the Verilog.
use crate::fast::{reg_name, Core, NREGS};
use crate::switch;
use crate::world::{Inputs, Outputs};

#[derive(Clone, Copy)]
pub struct CellRef { pub kind: u16, pub ins: [u16; 4], pub out: u16 }

pub struct Netlist {
    pub nets: usize,
    /// Logic cells in evaluation order, then flip-flops.
    pub cells: Vec<CellRef>,
    pub comb: usize,
    pub tables: Vec<u16>,
    pub lib: Vec<switch::Cell>,
    ports: Vec<Vec<u16>>,
    regs: Vec<Vec<u16>>,
}
const PORTS_IN: usize = 7;

impl Netlist {
    /// Format written by tools/netlist.mjs: little-endian u16 words.
    pub fn parse(data: &[u8]) -> Result<Netlist, String> {
        let mut w = data.chunks_exact(2).map(|b| u16::from_le_bytes([b[0], b[1]]));
        let mut n = || w.next().ok_or("chip file is cut short".to_string());
        if n()? != 0x4654 { return Err("not a chip file".into()); }
        let (nets, comb, ffs, nports, nregs) = (n()? as usize, n()? as usize, n()? as usize, n()? as usize, n()? as usize);
        if nregs != NREGS { return Err(format!("chip file has {nregs} registers, expected {NREGS}")); }
        let mut cells = vec![];
        for _ in 0..comb + ffs { cells.push(CellRef { kind: n()?, ins: [n()?, n()?, n()?, n()?], out: n()? }); }
        let mut lists = |count: usize| -> Result<Vec<Vec<u16>>, String> {
            (0..count).map(|_| { let k = n()?; (0..k).map(|_| n()).collect() }).collect()
        };
        let ports = lists(nports)?;
        let regs = lists(nregs)?;
        let lib = switch::library();
        let tables = lib.iter().map(|c| if c.ff { Ok(0) } else { c.truth() }).collect::<Result<_, _>>()?;
        Ok(Netlist { nets, cells, comb, tables, lib, ports, regs })
    }
}

#[derive(Clone)]
pub struct Gates {
    /// Settled value of every wire this cycle, and in the cycle before.
    pub v: Vec<u8>,
    pub prev: Vec<u8>,
}

impl Gates {
    pub fn new(n: &Netlist) -> Self {
        let mut v = vec![0; n.nets];
        v[1] = 1;
        Gates { prev: v.clone(), v }
    }

    fn put(&mut self, nets: &[u16], val: u32) {
        for (b, net) in nets.iter().enumerate() { if *net > 1 { self.v[*net as usize] = (val >> b & 1) as u8; } }
    }
    fn take(&self, nets: &[u16]) -> u32 {
        nets.iter().enumerate().fold(0, |a, (b, net)| a | (self.v[*net as usize] as u32) << b)
    }

    /// Put values on the input pins and let every gate settle.
    pub fn settle(&mut self, n: &Netlist, i: &Inputs) {
        for (p, val) in [i.rst as u32, i.irdata, i.drdata, i.buttons as u32, i.key_strobe as u32, i.key_code as u32, i.frame_tick as u32].into_iter().enumerate() {
            self.put(&n.ports[p], val);
        }
        for c in &n.cells[..n.comb] {
            let [a, b, d, e] = c.ins;
            let k = self.v[a as usize] | self.v[b as usize] << 1 | self.v[d as usize] << 2 | self.v[e as usize] << 3;
            self.v[c.out as usize] = (n.tables[c.kind as usize] >> k & 1) as u8;
        }
    }

    pub fn outputs(&self, n: &Netlist) -> Outputs {
        let p = |k: usize| self.take(&n.ports[PORTS_IN + k]);
        Outputs { iaddr: p(0), den: p(1) != 0, daddr: p(2), wdata: p(3), wstrb: p(4) as u8, page: p(5) != 0,
            wb_valid: p(6) != 0, wb_wen: p(7) != 0, wb_pc: p(8), wb_rd: p(9) as u8, wb_data: p(10) }
    }

    /// The clock edge: all flip-flops copy their input at the same moment.
    pub fn clock(&mut self, n: &Netlist) {
        self.prev.copy_from_slice(&self.v);
        for c in &n.cells[n.comb..] {
            // ins = D, E (E is wired to 1 for flip-flops without an enable)
            if self.prev[c.ins[1] as usize] != 0 { self.v[c.out as usize] = self.prev[c.ins[0] as usize]; }
        }
    }

    pub fn load(&mut self, n: &Netlist, core: &Core) {
        for (i, nets) in n.regs.iter().enumerate() { self.put(nets, core.get(i)); }
    }

    /// Read the flip-flops back out as registers. Bits that synthesis removed are constants here.
    pub fn save(&self, n: &Netlist) -> Core {
        let mut c = Core::new();
        for (i, nets) in n.regs.iter().enumerate() { c.set(i, self.take(nets)); }
        c
    }

    /// First register that differs from the fast simulator, if any.
    pub fn compare(&self, n: &Netlist, core: &Core) -> Option<String> {
        n.regs.iter().enumerate().find_map(|(i, nets)| {
            let (g, f) = (self.take(nets), core.get(i));
            (g != f).then(|| format!("{}: gates {g:08x}, fast {f:08x}", reg_name(i).0))
        })
    }
}
