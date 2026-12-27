//! Random Sea programs, compiled by our compiler and by GCC. Both must print the same numbers.
use crate::random::Rng;
use std::fmt::Write;

struct G { r: Rng, vars: Vec<(String, bool)>, depth: u32, funcs: Vec<(String, usize)>, n: u32, loops: u32 }
impl G {
    fn pick<'a>(&mut self, l: &[&'a str]) -> &'a str { let k = self.r.below(l.len() as u32) as usize; l[k] }
    fn num(&mut self) -> String { match self.r.below(5) { 0 => (self.r.below(5) as i32 - 2).to_string(), 1 => self.r.below(300).to_string(), 2 => format!("(-{})", self.r.below(5000)), 3 => (1u32 << self.r.below(31)).to_string(), _ => ((self.r.next() >> 1) as i32).to_string() } }
    fn place(&mut self) -> String {
        match self.r.below(10) {
            0 => { let e = self.expr(1); format!("ga[({e}) & 7]") } 1 => { let e = self.expr(1); format!("gc[({e}) & 15]") } 2 => { let e = self.expr(1); format!("gs[({e}) & 7]") }
            3 => { let e = self.expr(1); let f = self.pick(&["a", "b", "c", "d[1]", "d[2]"]); format!("pts[({e}) & 3].{f}") }
            4 => { let f = self.pick(&["a", "b", "c", "d[0]"]); format!("p->{f}") }
            5 => { let e = self.expr(1); let k = self.r.below(3); format!("grid[{k}][({e}) & 3]") }
            6 => self.pick(&["g1", "g2", "gu", "gch", "gsh"]).into(), _ => { let k = self.r.below(self.vars.len() as u32) as usize; if self.vars[k].1 { self.vars[k].0.clone() } else { "g1".into() } }
        }
    }
    fn expr(&mut self, d: u32) -> String {
        if d == 0 || self.r.below(6) == 0 { return match self.r.below(4) { 0 => self.num(), 1 => { let k = self.r.below(self.vars.len() as u32) as usize; self.vars[k].0.clone() } _ => if self.depth > 2 { self.num() } else { self.depth += 1; let p = self.place(); self.depth -= 1; p } }; }
        let a = self.expr(d - 1);
        let b = self.expr(d - 1);
        match self.r.below(22) {
            0 => format!("({a} * {b})"), 1 => { let k = self.num(); format!("({a} * {k})") }
            2 => format!("({a} / (({b} & 1023) + 1))"), 3 => format!("({a} % (({b} & 1023) + 1))"),
            4 => { let k = 1u32 << self.r.below(12); let o = self.pick(&["/", "%"]); format!("({a} {o} {k})") }
            5 => format!("({a} << ({b} & 31))"), 6 => format!("({a} >> ({b} & 31))"),
            7 => { let o = self.pick(&["&&", "||"]); format!("({a} {o} {b})") }
            8 => { let c = self.expr(d - 1); format!("({c} ? {a} : {b})") }
            9 => { let t = self.pick(&["char", "short", "unsigned", "int"]); format!("(({t}){a})") }
            10 => { let o = self.pick(&["-", "~", "!"]); format!("({o} {a})") }
            11 | 12 => { let o = self.pick(&["<", "<=", ">", ">=", "==", "!="]); format!("({a} {o} {b})") }
            13 if !self.funcs.is_empty() && self.loops < 2 => { let k = self.r.below(self.funcs.len() as u32) as usize; let (f, n) = self.funcs[k].clone(); let v: Vec<String> = (0..n).map(|_| self.expr(d - 1)).collect(); format!("{f}({})", v.join(", ")) }
            14 => { let k = self.r.below(100000); format!("((unsigned){a} / {}u)", k + 1) }
            15 => format!("((unsigned){a} < (unsigned){b})"),
            _ => { let o = self.pick(&["+", "-", "&", "|", "^", "+", "-"]); format!("({a} {o} {b})") }
        }
    }
    fn stmts(&mut self, o: &mut String, ind: usize, k: u32) {
        let p = "    ".repeat(ind);
        let keep = self.vars.len();
        for _ in 0..k {
            match self.r.below(12) {
                0 => { self.n += 1; let (n, e) = (self.n, self.expr(2)); let t = self.pick(&["int", "int", "unsigned", "char", "short"]); let _ = writeln!(o, "{p}{t} v{n} = {e};"); self.vars.push((format!("v{n}"), true)); }
                1 if ind < 4 => { let e = self.expr(2); let _ = writeln!(o, "{p}if ({e}) {{"); self.stmts(o, ind + 1, 2); if self.r.below(2) == 0 { let _ = writeln!(o, "{p}}} else {{"); self.stmts(o, ind + 1, 2); } let _ = writeln!(o, "{p}}}"); }
                2 if ind < 4 && self.loops < 2 => {
                    self.n += 1;
                    let (n, c) = (self.n, self.r.below(7) + 1);
                    let _ = match self.r.below(3) { 0 => writeln!(o, "{p}for (int i{n} = 0; i{n} < {c}; i{n}++) {{"), 1 => writeln!(o, "{p}int i{n} = {c}; while (i{n}-- > 0) {{"), _ => writeln!(o, "{p}int i{n} = {c}; do {{") };
                    let dw = o.trim_end().ends_with("do {");
                    self.vars.push((format!("i{n}"), false));
                    self.loops += 1;
                    self.stmts(o, ind + 1, 2);
                    if !dw && self.r.below(3) == 0 { let (e, w) = (self.expr(1), self.pick(&["break", "continue"])); let _ = writeln!(o, "{p}    if ({e}) {w};"); }
                    self.stmts(o, ind + 1, 1);
                    self.loops -= 1;
                    let _ = if dw { writeln!(o, "{p}}} while (--i{n} > 0);") } else { writeln!(o, "{p}}}") };
                    self.vars.pop();
                }
                3 => { let e = self.expr(1); let _ = writeln!(o, "{p}switch (({e}) & 3) {{"); for c in 0..3 { let _ = writeln!(o, "{p}case {c}:"); self.stmts(o, ind + 1, 1); if self.r.below(3) != 0 { let _ = writeln!(o, "{p}    break;"); } } let _ = writeln!(o, "{p}default:"); self.stmts(o, ind + 1, 1); let _ = writeln!(o, "{p}}}"); }
                4 => { let (l, x) = (self.place(), self.pick(&["++", "--"])); let _ = writeln!(o, "{p}{l}{x};"); }
                5 => { let l = self.place(); let e = self.expr(2); let _ = writeln!(o, "{p}g2 = ({l} = {e});"); }
                6 | 7 => { let l = self.place(); let op = self.pick(&["+=", "-=", "*=", "&=", "|=", "^="]); let e = self.expr(2); let _ = writeln!(o, "{p}{l} {op} {e};"); }
                8 => { let e = self.expr(1); let _ = writeln!(o, "{p}p = &pts[({e}) & 3];"); }
                9 => { let l = self.place(); let c = self.expr(1); let _ = writeln!(o, "{p}{l} = {l} / (({c} & 63) + 1);"); }
                _ => { let l = self.place(); let e = self.expr(3); let _ = writeln!(o, "{p}{l} = {e};"); }
            }
        }
        self.vars.truncate(keep);
    }
}

/// `out(x)` prints a number on both sides. Side effects in the same expression are avoided, since C leaves their order open.
pub fn program(seed: u64) -> String {
    let mut g = G { r: Rng(seed.wrapping_mul(0x9E3779B97F4A7C15) | 1), vars: vec![], depth: 0, funcs: vec![], n: 0, loops: 0 };
    let mut s = String::from("struct Pt { int a; char b; short c; int d[3]; };\nint g1 = 5, g2 = -77;\nunsigned gu = 4000000000;\nchar gch = 200;\nshort gsh = -300;\nint ga[8] = { 1, -2, 3, 4 };\nchar gc[16] = \"hello\";\nshort gs[8] = { -1, 2, -3 };\nstruct Pt pts[4] = { { 1, 2, 3, { 4, 5, 6 } }, { -9, 250, -5 } };\nstruct Pt* p = &pts[1];\nint grid[3][4] = { { 1, 2 }, { 3 } };\n");
    for f in 0..g.r.below(4) {
        let np = g.r.below(6) as usize;
        // helper functions are pure, so argument order cannot matter
        g.vars = (0..np).map(|k| (format!("a{k}"), true)).chain([("7".into(), false)]).collect();
        let ps: Vec<String> = (0..np).map(|k| format!("{} a{k}", g.pick(&["int", "int", "unsigned", "char", "short"]))).collect();
        let _ = writeln!(s, "int f{f}({}) {{", if np == 0 { "void".into() } else { ps.join(", ") });
        g.depth = 9;
        let e = g.expr(3);
        let _ = writeln!(s, "    int t = {e};");
        g.vars.push(("t".into(), true));
        for _ in 0..2 { let (c, e) = (g.expr(2), g.expr(2)); let _ = writeln!(s, "    if ({c}) t = {e};"); }
        let _ = writeln!(s, "    return t;\n}}");
        g.depth = 0;
        g.funcs.push((format!("f{f}"), np));
    }
    g.vars = vec![("x".into(), true), ("y".into(), true), ("u".into(), true), ("c".into(), true)];
    s += "int main(void) {\n    int x = 3;\n    int y = -4;\n    unsigned u = 123456789;\n    char c = 9;\n    int la[4];\n    int* q = &la[1];\n    *q = 5; q[1] = 6; *(q + 2) = 7; la[0] = *q++;\n";
    g.stmts(&mut s, 1, 14);
    s += "    out(x); out(y); out(u); out(c); out(g1); out(g2); out(gu); out(gch); out(gsh); out(*q + la[0]); out(q - la);\n    for (int i = 0; i < 8; i++) { out(ga[i]); out(gs[i]); out(gc[i]); }\n    for (int i = 0; i < 4; i++) { out(pts[i].a); out(pts[i].b); out(pts[i].c); out(pts[i].d[1]); out(pts[i].d[2]); out(grid[2][i]); }\n    out(sizeof(struct Pt)); out(p - pts);\n    return 0;\n}\n";
    s
}
