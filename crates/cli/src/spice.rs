//! Our transistor waveforms against LTspice, for every cell and a spread of input changes.
use fathom::{analog::*, switch::*};
use std::process::Command;

fn read_ascii(p: &str) -> Vec<(f64, f64)> {
    let b = std::fs::read(p).unwrap();
    let t: String = if b.iter().skip(1).step_by(2).take(50).all(|x| *x == 0) { String::from_utf16_lossy(&b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect::<Vec<_>>()) } else { String::from_utf8_lossy(&b).into_owned() };
    let v: Vec<f64> = t.split("Values:").nth(1).expect("no values in the LTspice output").split_whitespace().map(|x| x.parse().unwrap_or(f64::NAN)).collect();
    v.chunks_exact(3).map(|c| (c[1].abs() * 1e12, c[2])).collect()
}
fn crossing(w: &[(f64, f64)], from: f64) -> Option<f64> {
    w.windows(2).find(|p| p[1].0 > from && (p[0].1 - 0.9) * (p[1].1 - 0.9) <= 0.0 && p[0].1 != p[1].1).map(|p| p[0].0 + (0.9 - p[0].1) / (p[1].1 - p[0].1) * (p[1].0 - p[0].0))
}
pub fn check() {
    std::fs::create_dir_all("build/spice").unwrap();
    let exe = format!("{}/ADI/LTspice/LTspice.exe", std::env::var("LOCALAPPDATA").unwrap().replace('\\', "/") + "/Programs");
    let (mut runs, mut worst_v, mut worst_t) = (0, (0.0f64, String::new()), (0.0f64, String::new()));
    let mut rows = String::from("cell\tinputs\tour delay ps\tLTspice delay ps\tbiggest voltage gap V\n");
    for c in library() {
        let n = c.inputs.len();
        for k in 0..1u32 << n {
            // walk to the opposite corner and to a one-bit neighbour
            let mut tos = vec![!k & ((1 << n) - 1), k ^ 1];
            tos.dedup();
            for to in tos {
                let bits = |x: u32| (0..n).map(|b| (x >> b & 1) as u8).collect::<Vec<_>>();
                let (was, now) = (bits(k), bits(to));
                let start = if c.ff { c.holding(was[0]) } else { let mut v = c.fresh(); for (i, b) in c.inputs.iter().zip(&was) { v[*i] = *b; } c.settle(&mut v); v };
                let (span, w) = waves(&c, &was, &now, &start, 1201);
                let ours: Vec<(f64, f64)> = w.iter().enumerate().map(|(i, r)| (i as f64 * span / 1200.0, r[c.output] as f64)).collect();
                if (ours[0].1 - ours.last().unwrap().1).abs() < 0.5 { continue; }
                std::fs::write("build/spice/t.cir", spice(&c, &was, &now, &w[0])).unwrap();
                let _ = std::fs::remove_file("build/spice/t.raw");
                Command::new(&exe).args(["-b", "-ascii", "build/spice/t.cir"]).status().expect("LTspice did not start");
                let ref_ = read_ascii("build/spice/t.raw");
                let mut gap = 0.0f64;
                for p in ref_.windows(2) {
                    let i = p[1].0 / span * 1200.0;
                    if i < 1.0 || i >= 1200.0 { continue; }
                    let (a, f) = (i as usize, i.fract());
                    gap = gap.max((ours[a].1 * (1.0 - f) + ours[a + 1].1 * f - p[1].1).abs());
                }
                let from = if c.ff { 600.0 } else { 100.0 } + EDGE / 2.0;
                let (a, b) = (crossing(&ours, from - EDGE / 2.0).unwrap_or(f64::NAN) - from, crossing(&ref_, from - EDGE / 2.0).unwrap_or(f64::NAN) - from);
                let tag = format!("{} {k:0n$b}->{to:0n$b}", c.name);
                rows += &format!("{}\t{k:0n$b}->{to:0n$b}\t{a:.1}\t{b:.1}\t{gap:.4}\n", c.name);
                if gap > worst_v.0 { worst_v = (gap, tag.clone()); }
                if (a - b).abs() > worst_t.0 { worst_t = ((a - b).abs(), tag); }
                runs += 1;
            }
        }
    }
    std::fs::write("tests/spice.tsv", rows).unwrap();
    println!("LTspice: {runs} transitions; largest voltage gap {:.4} V ({}), largest delay gap {:.2} ps ({})", worst_v.0, worst_v.1, worst_t.0, worst_t.1);
}
