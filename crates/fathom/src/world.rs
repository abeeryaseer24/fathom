//! Everything outside the processor chip: RAM, video memory, keys, and the clock's cycle count.
//! Both simulators drive this same world through `Inputs` and `Outputs`.

pub const RAM_WORDS: usize = 32 * 1024; // 128 KB
pub const PAGE_WORDS: usize = 32 * 1024; // 128 KB window per video page
pub const FB_BYTES: usize = 320 * 240;
pub const CLOCK_HZ: u32 = 12_500_000;
/// One 640x480 VGA frame is 800x525 pixel clocks at 25 MHz: 210,000 of our cycles.
pub const FRAME_CYCLES: u32 = 210_000;

#[derive(Clone, Copy, Default, Debug, PartialEq, Eq)]
pub struct Inputs {
    pub irdata: u32,
    pub drdata: u32,
    pub buttons: u16,
    pub key_strobe: bool,
    pub key_code: u8,
    pub frame_tick: bool,
    pub rst: bool,
}

#[derive(Clone, Copy, Default, Debug, PartialEq, Eq)]
pub struct Outputs {
    pub iaddr: u32,
    pub den: bool,
    pub daddr: u32,
    pub wdata: u32,
    pub wstrb: u8,
    pub page: bool,
    pub wb_valid: bool,
    pub wb_wen: bool,
    pub wb_pc: u32,
    pub wb_rd: u8,
    pub wb_data: u32,
}

#[derive(Clone)]
pub struct World {
    pub ram: Vec<u32>,
    pub fb: Vec<u32>,
    pub pal: Vec<u32>,
    /// Who last wrote each word of video memory: instruction address / 4, and its caller's / 4 in the top half.
    /// The last instruction of the reader's own code that ran, so library work can be traced to its caller.
    pub user_pc: u32,
    pub writer: Vec<u32>,
    pub irdata: u32,
    pub drdata: u32,
    pub buttons: u16,
    pub keys: Vec<(u64, u8)>, // typed keys and the cycle they arrive on
    pub next_key: usize,
    pub vcount: u32,
    pub cycle: u64,
    pub shown_page: bool,
    pub console: Vec<u8>,
    pub exit: Option<u32>,
    pub retired: u64,
    pub rst: bool,
    /// Test mode: button, key and frame inputs follow a fixed formula of the cycle number.
    pub stim: bool,
    /// Official tests report by storing to a `tohost` variable; this is its address.
    pub tohost: Option<u32>,
}

pub fn lanes(strb: u8) -> u32 {
    (0..4).fold(0, |m, i| if strb >> i & 1 != 0 { m | 0xff << (8 * i) } else { m })
}

impl World {
    pub fn new() -> Self {
        World {
            ram: vec![0; RAM_WORDS], fb: vec![0; 2 * PAGE_WORDS], pal: vec![0; 256], user_pc: 0, writer: vec![0; 2 * PAGE_WORDS],
            irdata: 0, drdata: 0, buttons: 0, keys: vec![], next_key: 0, vcount: 0, cycle: 0, shown_page: false,
            console: vec![], exit: None, retired: 0, rst: true, stim: false, tohost: None,
        }
    }

    pub fn load(&mut self, image: &[u8]) {
        for (i, b) in image.iter().enumerate().take(self.ram.len() * 4) {
            let s = 8 * (i & 3);
            self.ram[i >> 2] = self.ram[i >> 2] & !(0xff << s) | (*b as u32) << s;
        }
    }

    #[inline]
    pub fn read(&self, addr: u32) -> u32 {
        let w = (addr >> 2) as usize;
        match addr >> 28 {
            0 if w < self.ram.len() => self.ram[w],
            1 => {
                let o = w & 0x3ff_ffff;
                if o < 2 * PAGE_WORDS { self.fb[o] } else if o - 2 * PAGE_WORDS < 256 { self.pal[o - 2 * PAGE_WORDS] } else { 0 }
            }
            _ => 0,
        }
    }

    pub fn peek8(&self, addr: u32) -> u8 { (self.read(addr) >> (8 * (addr & 3))) as u8 }

    #[inline]
    pub fn inputs(&self) -> Inputs {
        let mut i = Inputs { irdata: self.irdata, drdata: self.drdata, buttons: self.buttons, rst: self.rst, ..Default::default() };
        if self.stim {
            let c = self.cycle as u32;
            i.buttons = (c >> 9).wrapping_mul(0x9E37) as u16;
            i.key_strobe = c % 977 == 500;
            i.key_code = (c & 0x7f) as u8;
            i.frame_tick = c % 1500 == 7;
        } else {
            if let Some(&(c, k)) = self.keys.get(self.next_key) {
                if c <= self.cycle { i.key_strobe = true; i.key_code = k; }
            }
            i.frame_tick = self.vcount == FRAME_CYCLES - 1;
        }
        i
    }

    /// The clock edge, as the memories see it. Reads return the old contents.
    #[inline]
    pub fn edge(&mut self, i: &Inputs, o: &Outputs, ex_pc: u32) {
        self.irdata = self.ram.get((o.iaddr >> 2) as usize).copied().unwrap_or(0);
        if o.den {
            self.drdata = self.read(o.daddr);
            if o.wstrb != 0 { self.write(o, ex_pc); }
        }
        if i.key_strobe && !self.stim { self.next_key += 1; }
        if i.frame_tick { self.shown_page = o.page; }
        self.vcount = if self.vcount == FRAME_CYCLES - 1 { 0 } else { self.vcount + 1 };
        self.retired += o.wb_valid as u64;
        self.cycle += 1;
        self.rst = false;
    }

    fn write(&mut self, o: &Outputs, ex_pc: u32) {
        if self.tohost == Some(o.daddr) && self.exit.is_none() { self.exit = Some(o.wdata); }
        let m = lanes(o.wstrb);
        let w = (o.daddr >> 2) as usize;
        match o.daddr >> 28 {
            0 if w < self.ram.len() => self.ram[w] = self.ram[w] & !m | o.wdata & m,
            1 => {
                let k = w & 0x3ff_ffff;
                if k < 2 * PAGE_WORDS {
                    self.fb[k] = self.fb[k] & !m | o.wdata & m;
                    self.writer[k] = ex_pc;
                } else if k - 2 * PAGE_WORDS < 256 {
                    let p = &mut self.pal[k - 2 * PAGE_WORDS];
                    *p = (*p & !m | o.wdata & m) & 0xff_ffff;
                }
            }
            2 if !self.stim => match o.daddr & 0x1c {
                0x14 => if self.console.len() < 1 << 16 { self.console.push(o.wdata as u8) },
                0x1c => self.exit = Some(o.wdata),
                _ => {}
            },
            2 => if o.daddr & 0x1c == 0x1c { self.exit = Some(o.wdata) },
            _ => {}
        }
    }

    /// The picture on the screen, as RGBA.
    pub fn render(&self, out: &mut [u8]) {
        let base = if self.shown_page { PAGE_WORDS } else { 0 };
        for (w, px) in self.fb[base..base + FB_BYTES / 4].iter().zip(out.chunks_exact_mut(16)) {
            for k in 0..4 {
                let c = self.pal[(w >> (8 * k) & 0xff) as usize];
                px[4 * k] = (c >> 16) as u8;
                px[4 * k + 1] = (c >> 8) as u8;
                px[4 * k + 2] = c as u8;
                px[4 * k + 3] = 255;
            }
        }
    }
}
impl Default for World { fn default() -> Self { Self::new() } }
