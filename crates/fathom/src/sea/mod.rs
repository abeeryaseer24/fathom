//! Sea: a small C-like language. `compile` turns source text into assembly text plus debug notes.
//! Source positions are `file << 24 | line`; file 0 is your program and file 1 is the library.
mod gen;
mod lex;
mod parse;

use crate::asm::{assemble, Program};
pub const LIB: &str = include_str!("../../../../programs/lib/std.sea");
pub const RUNTIME: &str = include_str!("../../../../programs/lib/runtime.s");
pub const LIB_FILE: u32 = 1 << 24;
pub const RUNTIME_FILE: u32 = 2 << 24;

#[derive(Debug, Clone)]
pub struct Error { pub pos: u32, pub msg: String }
type Res<T> = Result<T, Error>;

#[derive(Default)]
pub struct Compiled { pub asm: String, pub program: Program, pub debug: String }

pub fn compile(src: &str) -> Result<Compiled, Vec<Error>> {
    let one = |e| vec![e];
    let mut toks = lex::lex(LIB, LIB_FILE).map_err(one)?;
    toks.pop(); // the library's end marker
    toks.extend(lex::lex(src, 0).map_err(one)?);
    let unit = parse::parse(toks)?;
    let (mut asm, debug) = gen::generate(unit).map_err(one)?;
    asm.insert_str(0, &format!(".loc {RUNTIME_FILE}\n")); // start-up code and helpers have no Sea line
    asm.push_str(&format!(".loc {RUNTIME_FILE}\n"));
    asm.push_str(RUNTIME);
    let program = assemble(&asm).map_err(|d| d.into_iter().map(|d| {
        // An assembler complaint about generated code still points at the Sea line it came from.
        let pos = asm.lines().take(d.line as usize).filter_map(|l| l.trim().strip_prefix(".loc ")).last().and_then(|s| s.parse().ok()).unwrap_or(0);
        Error { pos, msg: d.msg }
    }).collect::<Vec<_>>())?;
    Ok(Compiled { asm, program, debug })
}
