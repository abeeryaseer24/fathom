//! The running computer: one world, driven by either simulator, with time travel.
use crate::fast::{Core, DecodeCache};
use crate::gates::{Gates, Netlist};
use crate::world::{Outputs, World};
use std::collections::BTreeSet;

#[derive(Clone)]
struct Snapshot { core: Core, world: World }

pub struct Machine {
    pub world: World,
    pub core: Core,
    pub gates: Option<Gates>, // Some = the gates are driving the machine
    pub net: Option<Netlist>,
    dc: DecodeCache,
    snaps: Vec<Snapshot>,
    pub breaks: BTreeSet<u32>,
    pub watch: Option<u32>,
    /// Cycles where the gates drove the machine and the fast simulator checked them.
    pub checked: u64,
    pub mismatch: Option<String>,
    /// How often each instruction word finished, for the heat view.
    pub heat: Vec<u32>,
    pub last: Outputs,
    buttons_log: Vec<(u64, u16)>,
    pub hit: bool,
    /// Line number in the reader's own code for each instruction word, 0 for everything else.
    pub lines: Vec<u32>,
}

const SNAP_EVERY: u64 = 1 << 19;
const SNAP_MAX: usize = 48;

impl Machine {
    pub fn new(image: &[u8]) -> Self {
        let mut world = World::new();
        world.load(image);
        let mut m = Machine { world, core: Core::new(), gates: None, net: None, dc: DecodeCache::new(), snaps: vec![], breaks: BTreeSet::new(),
            watch: None, checked: 0, mismatch: None, heat: vec![0; crate::world::RAM_WORDS], last: Outputs::default(), buttons_log: vec![], hit: false, lines: vec![] };
        m.snap();
        m
    }

    fn snap(&mut self) {
        self.snaps.push(Snapshot { core: self.core.clone(), world: self.world.clone() });
        if self.snaps.len() > SNAP_MAX {
            // Keep the start and thin out the older half, so recent history stays dense.
            let half = SNAP_MAX / 2;
            let mut k = 0;
            self.snaps.retain(|_| { k += 1; k == 1 || k > half || k % 2 == 0 });
        }
    }

    /// Hand the machine to the gates: copy every flip-flop across, then let the logic settle.
    pub fn use_gates(&mut self, on: bool) {
        if !on { self.gates = None; return; }
        if let (Some(n), None) = (&self.net, &self.gates) {
            let mut g = Gates::new(n);
            g.load(n, &self.core);
            g.settle(n, &self.world.inputs());
            g.prev.copy_from_slice(&g.v);
            self.gates = Some(g);
        }
    }

    /// One clock cycle.
    #[inline]
    pub fn cycle(&mut self) {
        if self.world.cycle % SNAP_EVERY == 0 && self.snaps.last().map_or(true, |s| s.world.cycle < self.world.cycle) { self.snap(); }
        let i = self.world.inputs();
        if self.core.ex_valid != 0 && self.line_at(self.core.ex_pc) != 0 { self.world.user_pc = self.core.ex_pc; }
        // Who is storing: the instruction, and the last instruction of the reader's own code.
        let ex_pc = (self.core.ex_pc >> 2 & 0xffff) | (self.world.user_pc >> 2) << 16;
        if let (Some(g), Some(n)) = (&mut self.gates, &self.net) {
            g.settle(n, &i);
            let o = g.outputs(n);
            let f = self.core.step(&i, &mut self.dc);
            g.clock(n);
            self.world.edge(&i, &o, ex_pc);
            self.checked += 1;
            if self.mismatch.is_none() {
                self.mismatch = if !same(&o, &f) { Some(format!("outputs: gates {o:x?}, fast {f:x?}")) } else { g.compare(n, &self.core) };
            }
            g.settle(n, &self.world.inputs());
            self.last = o;
        } else {
            let o = self.core.step(&i, &mut self.dc);
            self.world.edge(&i, &o, ex_pc);
            self.last = o;
        }
        if self.last.wb_valid { if let Some(h) = self.heat.get_mut((self.last.wb_pc >> 2) as usize) { *h = h.wrapping_add(1); } }
    }

    /// Run up to `n` cycles; stops on a breakpoint or when the program exits.
    /// A breakpoint stops the machine when that instruction reaches Execute.
    pub fn run(&mut self, n: u32) -> u32 {
        self.hit = false;
        for k in 0..n {
            if self.world.exit.is_some() { return k; }
            self.cycle();
            if !self.breaks.is_empty() && self.core.ex_valid != 0 && self.breaks.contains(&self.core.ex_pc) { self.hit = true; return k + 1; }
            if let Some(a) = self.watch {
                if self.last.wstrb != 0 && self.last.daddr & !3 == a & !3 { self.hit = true; return k + 1; }
            }
        }
        n
    }

    /// Run until one more instruction enters Execute.
    pub fn step_instruction(&mut self) {
        for _ in 0..64 {
            if self.world.exit.is_some() { return; }
            self.cycle();
            if self.core.ex_valid != 0 { return; }
        }
    }

    /// Go to an earlier (or later) cycle: restore the nearest snapshot and run forward again.
    pub fn seek(&mut self, target: u64) {
        if target >= self.world.cycle {
            while self.world.cycle < target && self.world.exit.is_none() { self.cycle(); }
            return;
        }
        let was_gates = self.gates.take().is_some();
        let heat = std::mem::take(&mut self.heat); // a replay is not new work
        while self.snaps.len() > 1 && self.snaps.last().unwrap().world.cycle > target { self.snaps.pop(); }
        let s = self.snaps.last().unwrap().clone();
        let (keys, buttons) = (std::mem::take(&mut self.world.keys), self.world.buttons);
        self.core = s.core;
        self.world = s.world;
        // Keys typed after the snapshot still have to arrive during the replay.
        self.world.keys = keys;
        let log = std::mem::take(&mut self.buttons_log);
        let mut at = log.partition_point(|e| e.0 < self.world.cycle);
        while self.world.cycle < target {
            while at < log.len() && log[at].0 <= self.world.cycle { self.world.buttons = log[at].1; at += 1; }
            if was_gates && self.world.cycle + 1 == target { self.use_gates(true); }
            self.cycle();
        }
        if was_gates { self.use_gates(true); }
        self.heat = heat;
        self.world.keys.truncate(self.world.next_key);
        self.buttons_log = log;
        self.buttons_log.truncate(at);
        self.set_buttons(buttons);
    }

    #[inline]
    pub fn line_at(&self, pc: u32) -> u32 { self.lines.get((pc >> 2) as usize).copied().unwrap_or(0) }
    fn line_now(&self) -> u32 { if self.core.ex_valid != 0 { self.line_at(self.core.ex_pc) } else { 0 } }

    /// Run until another line of the reader's own code reaches Execute. Library calls run straight through.
    pub fn step_line(&mut self) {
        let (line, pc) = (self.line_now(), self.core.ex_pc);
        for _ in 0..4_000_000 {
            if self.world.exit.is_some() { return; }
            self.cycle();
            let l = self.line_now();
            if l != 0 && (l != line || self.core.ex_pc == pc) { return; }
        }
    }

    /// Go back to where the previous line of the reader's own code started.
    pub fn back_line(&mut self) {
        let here = self.world.cycle;
        let mut span = 2_000;
        loop {
            let from = here.saturating_sub(span);
            self.seek(from);
            let (mut line, mut best) = (if from == 0 { u32::MAX } else { 0 }, None);
            while self.world.cycle + 1 < here {
                self.cycle();
                let l = self.line_now();
                if l != 0 && l != line { if line != 0 { best = Some(self.world.cycle); } line = l; }
            }
            if let Some(c) = best { return self.seek(c); }
            if from == 0 { return self.seek(0); }
            span *= 10;
        }
    }

    pub fn back_instruction(&mut self) {
        let here = self.world.cycle;
        if here == 0 { return; }
        // Walk back one cycle at a time until Execute holds a real instruction again.
        let from = here.saturating_sub(64);
        self.seek(from);
        let mut best = from;
        while self.world.cycle + 1 < here { self.cycle(); if self.core.ex_valid != 0 { best = self.world.cycle; } }
        self.seek(best);
    }

    pub fn set_buttons(&mut self, b: u16) {
        if b != self.world.buttons { self.world.buttons = b; self.buttons_log.push((self.world.cycle, b)); }
    }
    pub fn type_key(&mut self, k: u8) { let c = self.world.cycle; self.world.keys.push((c, k)); }
}

/// Compare what matters: an address is only meaningful while memory is enabled, and so on.
pub fn same(a: &Outputs, b: &Outputs) -> bool {
    let n = |o: &Outputs| {
        let mut o = *o;
        if !o.den { o.daddr = 0; }
        o.wdata &= crate::world::lanes(o.wstrb);
        if !o.wb_valid { o.wb_wen = false; o.wb_pc = 0; }
        if !o.wb_wen { o.wb_rd = 0; o.wb_data = 0; }
        o
    };
    n(a) == n(b)
}
