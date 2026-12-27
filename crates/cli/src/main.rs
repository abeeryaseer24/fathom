use fathom::{fast::*, gates::*, iss::*, machine::same, world::*};
use std::{fs, process::Command, time::Instant};
mod random;

struct Job { name: String, image: Vec<u32>, ram: usize, max: u32, stim: bool, tohost: u32, sig: Option<(u32, u32, String)>, iss: bool, official: bool }

fn words(b: &[u8]) -> Vec<u32> { b.chunks(4).map(|c| c.iter().enumerate().fold(0, |a, (i, x)| a | (*x as u32) << (8 * i))).collect() }

fn world(j: &Job) -> World {
    let mut w = World::new();
    w.ram = vec![0; j.ram];
    w.ram[..j.image.len()].copy_from_slice(&j.image);
    w.stim = j.stim;
    if j.tohost != 0 { w.tohost = Some(j.tohost); }
    w
}

/// Verilog trace vs fast vs gates (every cycle) vs the reference (every instruction).
fn check(j: &Job, trace: &[u32], net: Option<&Netlist>, seen: &mut std::collections::BTreeMap<String, u64>) -> Result<(u64, u64), String> {
    let mut w = world(j);
    let mut core = Core::new();
    let mut dc = DecodeCache::new();
    let mut gates = net.map(Gates::new);
    let mut iss = j.iss.then(|| (Iss::new(), world(j)));
    let cycles = trace.len() / 6;
    for (c, t) in trace.chunks_exact(6).enumerate() {
        let v = Outputs { iaddr: t[0], den: t[1] & 1 != 0, wstrb: (t[1] >> 1 & 15) as u8, page: t[1] >> 5 & 1 != 0, wb_valid: t[1] >> 6 & 1 != 0,
            wb_wen: t[1] >> 7 & 1 != 0, wb_rd: (t[1] >> 8 & 31) as u8, daddr: t[2], wdata: t[3], wb_pc: t[4], wb_data: t[5] };
        let i = w.inputs();
        let ex_pc = core.ex_pc;
        let f = core.step(&i, &mut dc);
        if !same(&f, &v) { return Err(format!("cycle {c}: fast {f:x?}\n   verilog {v:x?}")); }
        if let (Some(g), Some(n)) = (&mut gates, net) {
            g.settle(n, &i);
            let o = g.outputs(n);
            if !same(&o, &v) { return Err(format!("cycle {c}: gates {o:x?}\n   verilog {v:x?}")); }
            g.clock(n);
            if let Some(e) = g.compare(n, &core) { return Err(format!("cycle {c}: flip-flops differ, {e}")); }
        }
        if v.wb_valid {
            if j.official || j.iss || j.stim { *seen.entry(fathom::disasm::mnemonic(w.read(v.wb_pc)).to_string()).or_default() += 1; }
            if let Some((r, rw)) = &mut iss {
                let mut k = 0;
                let got = loop { if let Some(x) = r.step(rw) { break x; } k += 1; if k > 99 { return Err("reference stuck".into()); } };
                let want = Retired { pc: v.wb_pc, rd: if v.wb_wen { v.wb_rd } else { 0 }, val: if v.wb_wen && v.wb_rd != 0 { v.wb_data } else { 0 } };
                if got != want { return Err(format!("cycle {c}: reference {got:x?}, verilog {want:x?}")); }
            }
        }
        w.edge(&i, &f, ex_pc);
    }
    if let Some((r, rw)) = &iss {
        // Execute runs two stages ahead of write-back, so let the reference finish the last instructions.
        if rw.exit.is_none() { let (mut a, mut b) = (Iss { x: r.x, pc: r.pc, csr: r.csr.clone() }, rw.clone()); for _ in 0..4 { if b.exit.is_some() { break; } a.step(&mut b); } if b.ram != w.ram || b.fb != w.fb { return Err("memory differs from the reference at the end".into()); } }
    }
    match w.exit {
        None => return Err(format!("did not finish in {cycles} cycles")),
        Some(1) => {}
        Some(x) => return Err(format!("reported failure in test case {}", x >> 1)),
    }
    if let Some((a, b, file)) = &j.sig {
        let want: Vec<u32> = fs::read_to_string(file).map_err(|e| e.to_string())?.split_whitespace().map(|s| u32::from_str_radix(s, 16).unwrap()).collect();
        let got = &w.ram[(*a / 4) as usize..(*b / 4) as usize];
        for (k, x) in want.iter().enumerate() { if got.get(k) != Some(x) { return Err(format!("signature word {k}: got {:x?}, official {x:08x}", got.get(k))); } }
    }
    Ok((cycles as u64, w.retired))
}

fn run_verilog(jobs: &[Job]) -> Vec<Vec<u32>> {
    let mut b: Vec<u8> = (jobs.len() as u32).to_le_bytes().to_vec();
    for j in jobs {
        for h in [j.image.len() as u32, j.ram as u32, j.max, j.stim as u32, j.tohost] { b.extend(h.to_le_bytes()); }
        for x in &j.image { b.extend(x.to_le_bytes()); }
    }
    fs::write("build/jobs.bin", b).unwrap();
    let ok = Command::new("build/plumb_sim.exe").args(["build/jobs.bin", "build/trace.bin"]).status().expect("build/plumb_sim.exe missing: run tools/build-verilator.sh");
    assert!(ok.success(), "verilog simulation failed");
    let t = words(&fs::read("build/trace.bin").unwrap());
    let mut p = 0;
    jobs.iter().map(|_| { let n = t[p] as usize * 6; p += 1 + n; t[p - n..p].to_vec() }).collect()
}

fn official() -> Vec<Job> {
    fs::read_to_string("build/official/manifest.tsv").expect("run tools/build-official.mjs").lines().map(|l| {
        let f: Vec<&str> = l.split('\t').collect();
        let n = |k: usize| f[k].parse::<u32>().unwrap();
        Job { name: f[0].into(), image: words(&fs::read(f[1]).unwrap()), ram: n(2) as usize, max: 2_000_000, stim: false, tohost: n(3),
            sig: (f[6] != "-").then(|| (n(4), n(5), f[6].into())), iss: false, official: true }
    }).collect()
}

fn verify(count: u64, base: u64) {
    let net = Netlist::parse(&fs::read("web/public/chip.bin").unwrap()).unwrap();
    let t0 = Instant::now();
    let na: std::collections::BTreeMap<String, String> = fs::read_to_string("tests/not-applicable.tsv").unwrap().lines().filter_map(|l| l.split_once('\t')).map(|(a, b)| (a.into(), b.into())).collect();
    let mut seen = Default::default();
    let mut report = String::from("test\tresult\n");
    let (mut pass, mut fail, mut cyc, mut ins) = (0, 0, 0, 0);
    let mut tally = |jobs: &[Job], seen: &mut std::collections::BTreeMap<String, u64>, report: &mut String| {
        for (j, t) in jobs.iter().zip(run_verilog(jobs)) {
            match check(j, &t, Some(&net), seen) {
                Ok((c, i)) => { pass += 1; cyc += c; ins += i; if j.official { *report += &format!("{}\tpass\n", j.name); } }
                Err(e) if na.contains_key(&j.name) => { *report += &format!("{}\tnot applicable: {}\n", j.name, na[&j.name]); let _ = e; }
                Err(e) => { fail += 1; println!("FAIL {}: {e}", j.name); *report += &format!("{}\tFAIL {}\n", j.name, e.lines().next().unwrap()); }
            }
        }
        let r = (pass, fail, cyc, ins);
        (pass, fail, cyc, ins) = (0, 0, 0, 0);
        r
    };
    let o = tally(&official(), &mut seen, &mut report);
    println!("official: {} pass, {} fail, {} not applicable, {} cycles", o.0, o.1, official().len() - o.0 - o.1, o.2);
    let mut seen2 = Default::default();
    let mut tot = (0, 0, 0u64, 0u64);
    let mut k = 0;
    while k < count {
        let n = (count - k).min(100);
        let jobs: Vec<Job> = (k..k + n).map(|s| { let s = s + base; let irq = s % 3 == 2; Job { name: format!("random-{s}"), image: random::program(s + 1, irq), ram: RAM_WORDS, max: 200_000, stim: irq, tohost: 0, sig: None, iss: !irq, official: false } }).collect();
        let r = tally(&jobs, &mut seen2, &mut report);
        tot = (tot.0 + r.0, tot.1 + r.1, tot.2 + r.2, tot.3 + r.3);
        k += n;
    }
    println!("random: {} pass, {} fail, {} cycles, {} instructions", tot.0, tot.1, tot.2, tot.3);
    println!("instructions finished in random programs: {}", seen2.iter().map(|(k, v)| format!("{k} {v}")).collect::<Vec<_>>().join(", "));
    println!("{:.1} s", t0.elapsed().as_secs_f32());
    report += &format!("random programs\t{} pass, {} fail; {} cycles, {} instructions; compared every cycle: Verilog, fast, gates\n", tot.0, tot.1, tot.2, tot.3);
    for (k, v) in &seen2 { report += &format!("random count {k}\t{v}\n"); }
    fs::write("tests/results.tsv", report).unwrap();
    if o.1 + tot.1 > 0 { std::process::exit(1); }
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    match a.get(1).map(|s| s.as_str()) {
        Some("verify") => verify(a.get(2).and_then(|s| s.parse().ok()).unwrap_or(300), a.get(3).and_then(|s| s.parse().ok()).unwrap_or(0)),
        _ => println!("usage: fathom-cli verify [programs] [first seed]"),
    }
}
