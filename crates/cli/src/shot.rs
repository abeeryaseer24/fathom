//! Run a program for a while and save the screen as a PNG.
use fathom::{machine::Machine, sea, world::*};
fn crc(b: &[u8]) -> u32 { !b.iter().fold(!0u32, |mut c, x| { c ^= *x as u32; for _ in 0..8 { c = if c & 1 != 0 { c >> 1 ^ 0xedb88320 } else { c >> 1 }; } c }) }
pub fn png(path: &str, w: u32, h: u32, rgba: &[u8]) {
    let mut raw = vec![];
    for r in rgba.chunks((w * 4) as usize) { raw.push(0); raw.extend(r); }
    let mut z = vec![0x78, 1];
    let n = raw.chunks(65535).count();
    for (i, c) in raw.chunks(65535).enumerate() { z.push((i + 1 == n) as u8); z.extend((c.len() as u16).to_le_bytes()); z.extend((!(c.len() as u16)).to_le_bytes()); z.extend(c); }
    let (a, b) = raw.iter().fold((1u32, 0u32), |(a, b), x| { let a = (a + *x as u32) % 65521; (a, (b + a) % 65521) });
    z.extend((b << 16 | a).to_be_bytes());
    let mut o = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut ch = |t: &[u8], d: &[u8]| { o.extend((d.len() as u32).to_be_bytes()); let mut v = t.to_vec(); v.extend(d); o.extend(&v); o.extend(crc(&v).to_be_bytes()); };
    let mut hd = vec![]; hd.extend(w.to_be_bytes()); hd.extend(h.to_be_bytes()); hd.extend([8, 6, 0, 0, 0]);
    ch(b"IHDR", &hd); ch(b"IDAT", &z); ch(b"IEND", &[]);
    std::fs::write(path, o).unwrap();
}
/// `script` is "frame:buttons,frame:buttons"; shots are taken at each listed frame.
pub fn shot(file: &str, out: &str, shots: &str, script: &str) {
    let c = sea::compile(&std::fs::read_to_string(file).unwrap()).unwrap_or_else(|e| { for x in &e { println!("line {}: {}", x.pos & 0xffffff, x.msg); } std::process::exit(1) });
    println!("{} bytes, {} of code", c.program.image.len(), c.program.text_len);
    let mut m = Machine::new(&c.program.image);
    let keys: Vec<(u64, u16)> = script.split(',').filter_map(|s| s.split_once(':')).map(|(a, b)| (a.parse().unwrap(), b.parse().unwrap())).collect();
    let shots: Vec<u64> = shots.split(',').map(|s| s.parse().unwrap()).collect();
    let mut buf = vec![0u8; 320 * 240 * 4 * shots.len()];
    let t = std::time::Instant::now();
    let (mut flips, mut page) = (0, false);
    for f in 0..=*shots.last().unwrap() {
        for k in &keys { if k.0 == f { m.set_buttons(k.1); } }
        m.run(FRAME_CYCLES);
        if m.world.shown_page != page { flips += 1; page = m.world.shown_page; }
        if let Some(i) = shots.iter().position(|s| *s == f) { m.world.render(&mut buf[i * 307200..(i + 1) * 307200]); println!("frame {f}: {flips} pictures shown"); flips = 0; }
        if let Some(x) = m.world.exit { println!("stopped with code {x} at {:x}, frame {f}", m.core.mepc); break; }
    }
    println!("{:.0} MHz, {:.2} cycles per instruction", m.world.cycle as f64 / t.elapsed().as_secs_f64() / 1e6, m.world.cycle as f64 / m.world.retired as f64);
    let mut by = std::collections::BTreeMap::new();
    for (k, h) in m.heat.iter().enumerate() { if *h > 0 { let a = k as u32 * 4; let s = c.program.symbols.iter().rev().find(|s| s.1 <= a).unwrap(); *by.entry(s.0.clone()).or_insert(0u64) += *h as u64; } }
    let mut v: Vec<_> = by.into_iter().collect(); v.sort_by_key(|x| std::cmp::Reverse(x.1));
    println!("{}", v.iter().take(14).map(|x| format!("{} {:.1}%", x.0, x.1 as f64 * 100.0 / m.world.retired as f64)).collect::<Vec<_>>().join(", "));
    png(out, 320, 240 * shots.len() as u32, &buf);
}
/// The program as a memory file, and the picture on the screen in each of the first frames, for checking the board design.
pub fn frames(file: &str, hex: &str, out: &str, n: u64) {
    let c = sea::compile(&std::fs::read_to_string(file).unwrap()).unwrap_or_else(|e| { println!("{}", e[0].msg); std::process::exit(1) });
    let mut image = c.program.image.clone();
    image.resize(RAM_WORDS * 4, 0);
    std::fs::write(hex, image.chunks(4).map(|w| format!("{:08x}\n", u32::from_le_bytes(w.try_into().unwrap()))).collect::<String>()).unwrap();
    let mut m = Machine::new(&c.program.image);
    let (mut v, mut buf) = (vec![], vec![0u8; 320 * 240 * 4]);
    for _ in 0..=n { m.world.render(&mut buf); v.extend(buf.chunks(4).flat_map(|p| [p[0], p[1], p[2]])); m.run(FRAME_CYCLES); }
    std::fs::write(out, v).unwrap();
}
