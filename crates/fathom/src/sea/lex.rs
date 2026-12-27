//! Text -> tokens.
use super::{Error, Res};
#[derive(Clone, Debug, PartialEq)]
pub enum T { Num(i64, bool), Str(Vec<u8>), Id(String), P(&'static str), End }
#[derive(Clone, Debug)]
pub struct Tok { pub t: T, pub pos: u32 }

const PUNCT: &[&str] = &["<<=", ">>=", "==", "!=", "<=", ">=", "&&", "||", "<<", ">>", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "++", "--", "->",
    "+", "-", "*", "/", "%", "&", "|", "^", "~", "!", "<", ">", "=", "?", ":", ";", ",", ".", "(", ")", "[", "]", "{", "}"];

pub fn lex(src: &str, file: u32) -> Res<Vec<Tok>> {
    let s = src.as_bytes();
    let (mut i, mut pos, mut out) = (0, file | 1, vec![]);
    while i < s.len() {
        let c = s[i];
        let err = |m: &str| Err(Error { pos, msg: m.into() });
        if c == b'\n' { pos += 1; i += 1; continue; }
        if c.is_ascii_whitespace() { i += 1; continue; }
        if s[i..].starts_with(b"//") { while i < s.len() && s[i] != b'\n' { i += 1; } continue; }
        if s[i..].starts_with(b"/*") {
            let start = pos;
            i += 2;
            while !s[i.min(s.len())..].starts_with(b"*/") {
                if i >= s.len() { return Err(Error { pos: start, msg: "this comment is never closed".into() }); }
                if s[i] == b'\n' { pos += 1; }
                i += 1;
            }
            i += 2;
            continue;
        }
        let st = i;
        let t = if c.is_ascii_digit() {
            while i < s.len() && (s[i].is_ascii_alphanumeric() || s[i] == b'_') { i += 1; }
            let raw = src[st..i].replace('_', "").to_lowercase();
            let (raw, uns) = match raw.strip_suffix('u') { Some(r) => (r.to_string(), true), None => (raw, false) };
            let v = if let Some(h) = raw.strip_prefix("0x") { i64::from_str_radix(h, 16) } else if let Some(b) = raw.strip_prefix("0b") { i64::from_str_radix(b, 2) } else { raw.parse() };
            match v { Ok(v) if v <= u32::MAX as i64 => T::Num(v, uns || v > i32::MAX as i64), _ => return err("this number is not valid or does not fit in 32 bits") }
        } else if c.is_ascii_alphabetic() || c == b'_' {
            while i < s.len() && (s[i].is_ascii_alphanumeric() || s[i] == b'_') { i += 1; }
            T::Id(src[st..i].into())
        } else if c == b'"' || c == b'\'' {
            i += 1;
            while i < s.len() && s[i] != c && s[i] != b'\n' { i += if s[i] == b'\\' { 2 } else { 1 }; }
            if i >= s.len() || s[i] != c { return err(if c == b'"' { "this text is missing its closing \"" } else { "this character is missing its closing '" }); }
            let b = crate::asm::unescape(&src[st + 1..i]).map_err(|msg| Error { pos, msg })?;
            i += 1;
            if c == b'"' { T::Str(b) } else if b.len() == 1 { T::Num(b[0] as i64, false) } else { return err("a character in ' ' must be exactly one letter"); }
        } else if let Some(p) = PUNCT.iter().find(|p| s[i..].starts_with(p.as_bytes())) { i += p.len(); T::P(p) }
        else { return err(&format!("`{}` does not belong here", src[i..].chars().next().unwrap_or('?'))); };
        // Texts written side by side join into one, which keeps pixel art readable.
        if let (T::Str(b), Some(Tok { t: T::Str(a), .. })) = (&t, out.last_mut()) { a.extend(b); continue; }
        out.push(Tok { t, pos });
    }
    out.push(Tok { t: T::End, pos });
    Ok(out)
}
