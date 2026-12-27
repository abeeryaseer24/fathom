//! Tokens -> a typed tree. Names are resolved and types checked on the way through.
use super::lex::{Tok, T};
use super::{Error, Res};
use std::collections::HashMap;
use std::rc::Rc;

#[derive(Clone, Debug, PartialEq)]
pub enum Ty { Void, Int, Uint, Char, Short, Ptr(Rc<Ty>), Arr(Rc<Ty>, u32), Struct(usize) }
impl Ty {
    pub fn is_int(&self) -> bool { matches!(self, Ty::Int | Ty::Uint | Ty::Char | Ty::Short) }
    pub fn is_ptr(&self) -> bool { matches!(self, Ty::Ptr(_)) }
    pub fn unsigned(&self) -> bool { matches!(self, Ty::Uint | Ty::Ptr(_)) }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Op { Add, Sub, Mul, Div, Mod, And, Or, Xor, Shl, Shr, Lt, Le, Eq, Ne }
#[derive(Clone, Debug)]
pub enum K {
    Num(i32),
    Global(String, i32), Local(usize, i32), Deref(Box<E>), // places in memory (or a register)
    Addr(Box<E>),
    Bin(Op, Box<E>, Box<E>),
    AndAnd(Box<E>, Box<E>), OrOr(Box<E>, Box<E>), Not(Box<E>), Cond(Box<E>, Box<E>, Box<E>),
    Trunc(Box<E>), // cut down to the type's 8 or 16 bits
    Assign(Box<E>, Box<E>),
    Update(Op, Box<E>, Box<E>, bool), // op=, ++ and --; true = the value is what it was before
    Call(String, Vec<E>),
}
#[derive(Clone, Debug)]
pub struct E { pub k: K, pub ty: Ty, pub pos: u32 }
#[derive(Debug)]
pub enum S {
    Expr(E), If(E, Box<S>, Option<Box<S>>), While(E, Box<S>), Do(Box<S>, E), For(Box<S>, Option<E>, Option<E>, Box<S>),
    Return(Option<E>, u32), Break(u32), Continue(u32), Block(Vec<S>), Switch(E, Vec<(Option<i32>, usize)>, Vec<S>, u32), Asm(String, u32),
}
#[derive(Debug)]
pub struct Local { pub name: String, pub ty: Ty, pub in_memory: bool, pub weight: f64, pub from: u32, pub to: u32, pub pos: u32, pub end_pos: u32 }
#[derive(Debug)]
pub struct Func { pub name: String, pub params: usize, pub locals: Vec<Local>, pub body: S, pub pos: u32, pub calls: Vec<String> }
#[derive(Debug)]
pub struct Global { pub name: String, pub ty: Ty, pub size: u32, pub align: u32, pub init: Vec<Init>, pub pos: u32, pub uses: Vec<String> }
#[derive(Debug, Clone)]
pub enum Init { Val(u32, i32), Sym(String, i32), Zero(u32) }
pub struct Unit { pub funcs: Vec<Func>, pub globals: Vec<Global>, pub structs: Vec<Struct> }
#[derive(Debug, Clone)]
pub struct Struct { pub name: String, pub fields: Vec<(String, Ty, u32)>, pub size: u32, pub align: u32 }

#[derive(Clone)]
struct Sig { ret: Ty, params: Vec<Ty> }
#[derive(Clone)]
enum Name { Local(usize), Global(Ty), Const(i32, Ty) }

struct P {
    t: Vec<Tok>, i: usize,
    names: Vec<HashMap<String, Name>>, sigs: HashMap<String, Sig>,
    structs: Vec<Struct>, tags: HashMap<String, usize>,
    globals: Vec<Global>, strings: HashMap<Vec<u8>, String>,
    locals: Vec<Local>, clock: u32, weight: f64, calls: Vec<String>, ret: Ty, loops: u32, switches: u32,
}

pub fn parse(t: Vec<Tok>) -> Result<Unit, Vec<Error>> {
    let mut p = P { t, i: 0, names: vec![HashMap::new()], sigs: HashMap::new(), structs: vec![], tags: HashMap::new(), globals: vec![], strings: HashMap::new(),
        locals: vec![], clock: 0, weight: 1.0, calls: vec![], ret: Ty::Void, loops: 0, switches: 0 };
    let bodies = p.top().map_err(|e| vec![e])?;
    let mut funcs = vec![];
    let mut errs = vec![];
    for (name, params, at, pos) in bodies {
        match p.func(name, params, at, pos) { Ok(f) => funcs.push(f), Err(e) => { errs.push(e); p.names.truncate(1); } }
    }
    if p.sigs.get("main").is_none() && errs.is_empty() { errs.push(Error { pos: 1, msg: "there is no `main` function, so the program has nowhere to start".into() }); }
    if errs.is_empty() { Ok(Unit { funcs, globals: p.globals, structs: p.structs }) } else { Err(errs) }
}

type Body = (String, Vec<(String, Ty)>, usize, u32);
const TYPES: [&str; 8] = ["int", "uint", "unsigned", "char", "short", "void", "struct", "const"];

impl P {
    fn pos(&self) -> u32 { self.t[self.i].pos }
    fn err<X>(&self, m: impl Into<String>) -> Res<X> { Err(Error { pos: self.pos(), msg: m.into() }) }
    fn at(&self, p: &str) -> bool { matches!(&self.t[self.i].t, T::P(q) if *q == p) }
    fn at_id(&self, p: &str) -> bool { matches!(&self.t[self.i].t, T::Id(q) if q == p) }
    fn eat(&mut self, p: &str) -> bool { let r = self.at(p); if r { self.i += 1; } r }
    fn eat_id(&mut self, p: &str) -> bool { let r = self.at_id(p); if r { self.i += 1; } r }
    fn show(&self) -> String { match &self.t[self.i].t { T::Num(n, _) => n.to_string(), T::Str(_) => "text".into(), T::Id(s) => format!("`{s}`"), T::P(p) => format!("`{p}`"), T::End => "the end of the program".into() } }
    fn want(&mut self, p: &str) -> Res<()> {
        if self.eat(p) { return Ok(()); }
        // A missing ; is best reported on the line that needed it.
        if p == ";" && self.i > 0 { return Err(Error { pos: self.t[self.i - 1].pos, msg: format!("expected `;` before {}", self.show()) }); }
        self.err(format!("expected `{p}`, found {}", self.show()))
    }
    fn id(&mut self) -> Res<String> { if let T::Id(s) = &self.t[self.i].t { let s = s.clone(); self.i += 1; Ok(s) } else { self.err(format!("expected a name, found {}", self.show())) } }

    pub fn size(&self, t: &Ty) -> u32 { match t { Ty::Void => 1, Ty::Char => 1, Ty::Short => 2, Ty::Int | Ty::Uint | Ty::Ptr(_) => 4, Ty::Arr(e, n) => self.size(e) * n, Ty::Struct(s) => self.structs[*s].size } }
    fn align(&self, t: &Ty) -> u32 { match t { Ty::Arr(e, _) => self.align(e), Ty::Struct(s) => self.structs[*s].align, t => self.size(t) } }
    fn show_ty(&self, t: &Ty) -> String { match t { Ty::Void => "void".into(), Ty::Int => "int".into(), Ty::Uint => "uint".into(), Ty::Char => "char".into(), Ty::Short => "short".into(),
        Ty::Ptr(p) => format!("{}*", self.show_ty(p)), Ty::Arr(e, n) => format!("{}[{n}]", self.show_ty(e)), Ty::Struct(s) => format!("struct {}", self.structs[*s].name) } }

    fn is_type(&self) -> bool { matches!(&self.t[self.i].t, T::Id(s) if TYPES.contains(&s.as_str())) }
    fn base(&mut self) -> Res<(Ty, bool)> {
        let mut c = self.eat_id("const");
        let t = match self.id()?.as_str() {
            "int" => Ty::Int, "uint" => Ty::Uint, "char" => Ty::Char, "short" => Ty::Short, "void" => Ty::Void,
            "unsigned" => { if self.eat_id("char") { Ty::Char } else { self.eat_id("int"); Ty::Uint } }
            "struct" => { let n = self.id()?; match self.tags.get(&n) { Some(k) => Ty::Struct(*k), None => return self.err(format!("there is no struct called `{n}`")) } }
            o => { self.i -= 1; return self.err(format!("`{o}` is not a type")); }
        };
        c |= self.eat_id("const");
        Ok((t, c))
    }
    fn stars(&mut self, mut t: Ty) -> Ty { while self.eat("*") { self.eat_id("const"); t = Ty::Ptr(Rc::new(t)); } t }
    fn dims(&mut self, t: Ty) -> Res<(Ty, bool)> {
        if !self.eat("[") { return Ok((t, false)); }
        let open = self.at("]");
        let n = if open { 0 } else { let n = self.constant()?; if n < 1 { return self.err("an array needs at least one element"); } n as u32 };
        self.want("]")?;
        let (inner, bad) = self.dims(t)?;
        if bad { return self.err("only the first size may be left out"); }
        Ok((Ty::Arr(Rc::new(inner), n), open))
    }

    // ---- top level
    fn top(&mut self) -> Res<Vec<Body>> {
        let mut bodies = vec![];
        while self.t[self.i].t != T::End {
            let pos = self.pos();
            if self.at_id("struct") && matches!(self.t.get(self.i + 2).map(|t| &t.t), Some(T::P("{"))) { self.struct_def()?; continue; }
            if self.eat_id("enum") { self.enum_def()?; continue; }
            let ext = self.eat_id("extern");
            if !self.is_type() { return self.err(format!("expected a function or variable here, found {}", self.show())); }
            let (b, konst) = self.base()?;
            let first = self.i;
            let ty = self.stars(b.clone());
            let name = self.id()?;
            if self.at("(") {
                self.i += 1;
                let mut ps = vec![];
                if !(self.at_id("void") && matches!(self.t[self.i + 1].t, T::P(")"))) {
                    while !self.at(")") {
                        let (b, _) = self.base()?;
                        let t = self.stars(b);
                        let n = self.id()?;
                        let t = match self.dims(t)?.0 { Ty::Arr(e, _) => Ty::Ptr(e), t => t };
                        if !(t.is_int() || t.is_ptr()) { return self.err("parameters can be numbers or pointers; pass a struct as a pointer"); }
                        ps.push((n, t));
                        if !self.eat(",") { break; }
                    }
                } else { self.i += 1; }
                self.want(")")?;
                if ps.len() > 8 { return self.err("at most 8 parameters"); }
                if matches!(ty, Ty::Struct(_)) { return self.err("functions cannot return a struct; pass a pointer to fill in instead"); }
                let known = self.sigs.insert(name.clone(), Sig { ret: ty, params: ps.iter().map(|p| p.1.clone()).collect() }).is_some();
                if self.eat(";") { if !ext { self.sigs.remove(&name); } continue; }
                if known { return Err(Error { pos, msg: format!("`{name}` is defined twice") }); }
                let at = self.i;
                self.want("{")?;
                let mut depth = 1;
                while depth > 0 {
                    if self.at("{") { depth += 1; } else if self.at("}") { depth -= 1; } else if self.t[self.i].t == T::End { return Err(Error { pos, msg: format!("the `{{` of `{name}` is never closed") }); }
                    self.i += 1;
                }
                bodies.push((name, ps, at, pos));
                continue;
            }
            self.i = first;
            loop {
                let t = self.stars(b.clone());
                let pos = self.pos();
                let name = self.id()?;
                let (mut ty, open) = self.dims(t)?;
                if ty == Ty::Void { return self.err("a variable cannot be void"); }
                if self.names[0].contains_key(&name) { return Err(Error { pos, msg: format!("`{name}` is defined twice") }); }
                let mut init = vec![];
                if self.eat("=") {
                    if konst && ty.is_int() { let v = self.constant()?; self.names[0].insert(name, Name::Const(v, if ty == Ty::Uint { Ty::Uint } else { Ty::Int })); if self.eat(",") { continue; } self.want(";")?; break; }
                    self.init(&mut ty, &mut init)?;
                }
                if open && matches!(ty, Ty::Arr(_, 0)) { return self.err("this array needs a size or a list of values"); }
                let uses = init.iter().filter_map(|i| if let Init::Sym(s, _) = i { Some(s.clone()) } else { None }).collect();
                self.names[0].insert(name.clone(), Name::Global(ty.clone()));
                self.globals.push(Global { name, size: self.size(&ty), align: self.align(&ty), ty, init, pos, uses });
                if !self.eat(",") { self.want(";")?; break; }
            }
        }
        Ok(bodies)
    }
    fn struct_def(&mut self) -> Res<()> {
        self.i += 1;
        let name = self.id()?;
        if self.tags.contains_key(&name) { return self.err(format!("struct `{name}` is defined twice")); }
        let k = self.structs.len();
        self.tags.insert(name.clone(), k);
        self.structs.push(Struct { name, fields: vec![], size: 0, align: 1 });
        self.want("{")?;
        while !self.eat("}") {
            let (b, _) = self.base()?;
            loop {
                let t = self.stars(b.clone());
                let n = self.id()?;
                let t = self.dims(t)?.0;
                if t == Ty::Struct(k) { return self.err("a struct cannot contain itself; use a pointer"); }
                let (sz, al) = (self.size(&t), self.align(&t));
                let s = &mut self.structs[k];
                let off = (s.size + al - 1) & !(al - 1);
                s.fields.push((n, t, off));
                s.size = off + sz;
                s.align = s.align.max(al);
                if !self.eat(",") { break; }
            }
            self.want(";")?;
        }
        let s = &mut self.structs[k];
        s.size = (s.size + s.align - 1) & !(s.align - 1);
        self.want(";")
    }
    fn enum_def(&mut self) -> Res<()> {
        if !self.at("{") { self.id()?; }
        self.want("{")?;
        let mut v = 0;
        while !self.eat("}") {
            let n = self.id()?;
            if self.eat("=") { v = self.constant()?; }
            self.names[0].insert(n, Name::Const(v, Ty::Int));
            v += 1;
            if !self.eat(",") { self.want("}")?; break; }
        }
        self.want(";")
    }
    fn constant(&mut self) -> Res<i32> {
        let pos = self.pos();
        let e = self.ternary()?;
        if let K::Num(v) = e.k { Ok(v) } else { Err(Error { pos, msg: "this has to be a constant the compiler can work out".into() }) }
    }
    fn init(&mut self, ty: &mut Ty, out: &mut Vec<Init>) -> Res<()> {
        match ty.clone() {
            Ty::Arr(el, n) => {
                let mut count = 0;
                if let (T::Str(s), Ty::Char) = (&self.t[self.i].t, &*el) {
                    let s = s.clone();
                    self.i += 1;
                    for b in &s { out.push(Init::Val(1, *b as i32)); }
                    out.push(Init::Val(1, 0));
                    count = s.len() as u32 + 1;
                } else {
                    self.want("{")?;
                    while !self.eat("}") { let mut e = (*el).clone(); self.init(&mut e, out)?; count += 1; if !self.eat(",") { self.want("}")?; break; } }
                }
                let n = if n == 0 { *ty = Ty::Arr(el.clone(), count); count } else { n };
                if count > n { return self.err(format!("{count} values for an array of {n}")); }
                if count < n { out.push(Init::Zero((n - count) * self.size(&el))); }
            }
            Ty::Struct(k) => {
                self.want("{")?;
                let s = self.structs[k].clone();
                let mut at = 0;
                for (_, t, off) in &s.fields {
                    if self.at("}") { break; }
                    if *off > at { out.push(Init::Zero(off - at)); }
                    self.init(&mut t.clone(), out)?;
                    at = off + self.size(t);
                    if !self.eat(",") { break; }
                }
                self.want("}")?;
                if at < s.size { out.push(Init::Zero(s.size - at)); }
            }
            t => {
                let e = self.ternary()?;
                let e = self.convert(e, &t)?;
                match e.k {
                    K::Num(v) => out.push(Init::Val(self.size(&t), v)),
                    K::Addr(p) if matches!(p.k, K::Global(..)) => if let K::Global(n, o) = p.k { out.push(Init::Sym(n, o)) },
                    _ => return self.err("a global's starting value has to be constant"),
                }
            }
        }
        Ok(())
    }

    // ---- functions
    fn func(&mut self, name: String, params: Vec<(String, Ty)>, at: usize, pos: u32) -> Res<Func> {
        self.i = at;
        self.locals.clear();
        self.calls.clear();
        (self.clock, self.weight, self.loops, self.switches) = (0, 1.0, 0, 0);
        self.ret = self.sigs[&name].ret.clone();
        self.names.push(HashMap::new());
        for (n, t) in &params { self.declare(n.clone(), t.clone(), pos)?; }
        let body = self.block()?;
        self.close_scope();
        let mut calls = std::mem::take(&mut self.calls);
        calls.sort();
        calls.dedup();
        Ok(Func { name, params: params.len(), locals: std::mem::take(&mut self.locals), body, pos, calls })
    }
    fn declare(&mut self, name: String, ty: Ty, pos: u32) -> Res<usize> {
        if self.names.last().unwrap().contains_key(&name) { return Err(Error { pos, msg: format!("`{name}` is already declared here") }); }
        let k = self.locals.len();
        let mem = matches!(ty, Ty::Arr(..) | Ty::Struct(_));
        self.locals.push(Local { name: name.clone(), ty, in_memory: mem, weight: 0.0, from: self.clock, to: u32::MAX, pos, end_pos: 0 });
        self.names.last_mut().unwrap().insert(name, Name::Local(k));
        Ok(k)
    }
    fn close_scope(&mut self) {
        let end = self.t[self.i.saturating_sub(1)].pos;
        self.clock += 1;
        for n in self.names.pop().unwrap().values() { if let Name::Local(k) = n { self.locals[*k].to = self.clock; self.locals[*k].end_pos = end; } }
    }
    fn block(&mut self) -> Res<S> {
        self.want("{")?;
        self.names.push(HashMap::new());
        let mut v = vec![];
        while !self.at("}") { v.push(self.stmt()?); }
        self.i += 1;
        self.close_scope();
        Ok(S::Block(v))
    }
    fn in_loop<X>(&mut self, f: impl FnOnce(&mut Self) -> Res<X>) -> Res<X> { let w = self.weight; self.weight *= 8.0; let r = f(self); self.weight = w; r }
    fn body(&mut self) -> Res<S> { self.loops += 1; let r = self.stmt(); self.loops -= 1; r }
    fn cond(&mut self) -> Res<E> { let e = self.expr()?; self.scalar(e) }

    fn stmt(&mut self) -> Res<S> {
        let pos = self.pos();
        self.clock += 1;
        if self.at("{") { return self.block(); }
        if self.eat(";") { return Ok(S::Block(vec![])); }
        if self.is_type() { return self.local_decl(); }
        let word = if let T::Id(s) = &self.t[self.i].t { s.clone() } else { String::new() };
        match word.as_str() {
            "if" => {
                self.i += 1;
                self.want("(")?;
                let c = self.cond()?;
                self.want(")")?;
                let a = self.stmt()?;
                let b = if self.eat_id("else") { Some(Box::new(self.stmt()?)) } else { None };
                Ok(S::If(c, Box::new(a), b))
            }
            "while" => { self.i += 1; self.in_loop(|p| { p.want("(")?; let c = p.cond()?; p.want(")")?; Ok(S::While(c, Box::new(p.body()?))) }) }
            "do" => {
                self.i += 1;
                self.in_loop(|p| { let b = p.body()?; if !p.eat_id("while") { return p.err("expected `while` after the body of `do`"); } p.want("(")?; let c = p.cond()?; p.want(")")?; p.want(";")?; Ok(S::Do(Box::new(b), c)) })
            }
            "for" => {
                self.i += 1;
                self.want("(")?;
                self.names.push(HashMap::new());
                let init = if self.eat(";") { S::Block(vec![]) } else if self.is_type() { self.local_decl()? } else { let e = self.expr()?; self.want(";")?; S::Expr(e) };
                let s = self.in_loop(|p| {
                    let c = if p.at(";") { None } else { Some(p.cond()?) };
                    p.want(";")?;
                    let st = if p.at(")") { None } else { Some(p.expr()?) };
                    p.want(")")?;
                    Ok(S::For(Box::new(init), c, st, Box::new(p.body()?)))
                })?;
                self.close_scope();
                Ok(s)
            }
            "switch" => {
                self.i += 1;
                self.want("(")?;
                let v = self.cond()?;
                self.want(")")?;
                self.want("{")?;
                self.names.push(HashMap::new());
                self.switches += 1;
                let (mut cases, mut body) = (vec![], vec![]);
                while !self.eat("}") {
                    if self.eat_id("case") {
                        let k = self.constant()?;
                        if cases.iter().any(|c: &(Option<i32>, usize)| c.0 == Some(k)) { return self.err(format!("case {k} appears twice")); }
                        self.want(":")?;
                        cases.push((Some(k), body.len()));
                    } else if self.eat_id("default") { self.want(":")?; cases.push((None, body.len())); }
                    else { body.push(self.stmt()?); }
                }
                self.switches -= 1;
                self.close_scope();
                Ok(S::Switch(v, cases, body, pos))
            }
            "return" => {
                self.i += 1;
                let r = if self.at(";") { None } else { Some(self.expr()?) };
                let ret = self.ret.clone();
                let r = match (r, ret) {
                    (None, Ty::Void) => None,
                    (None, _) => return Err(Error { pos, msg: "this function has to return a value".into() }),
                    (Some(_), Ty::Void) => return Err(Error { pos, msg: "this function is void, so it cannot return a value".into() }),
                    (Some(e), t) => Some(self.convert(e, &t)?),
                };
                self.want(";")?;
                Ok(S::Return(r, pos))
            }
            "break" => { self.i += 1; self.want(";")?; if self.loops + self.switches == 0 { return Err(Error { pos, msg: "`break` only works inside a loop or switch".into() }); } Ok(S::Break(pos)) }
            "continue" => { self.i += 1; self.want(";")?; if self.loops == 0 { return Err(Error { pos, msg: "`continue` only works inside a loop".into() }); } Ok(S::Continue(pos)) }
            "asm" => {
                self.i += 1;
                self.want("(")?;
                let s = if let T::Str(s) = &self.t[self.i].t { String::from_utf8_lossy(s).into_owned() } else { return self.err("asm needs text in quotes"); };
                self.i += 1;
                self.want(")")?;
                self.want(";")?;
                Ok(S::Asm(s, pos))
            }
            "else" => self.err("this `else` has no matching `if`"),
            _ => { let e = self.expr()?; self.want(";")?; Ok(S::Expr(e)) }
        }
    }
    fn local_decl(&mut self) -> Res<S> {
        let (b, konst) = self.base()?;
        let mut out = vec![];
        loop {
            let t = self.stars(b.clone());
            let pos = self.pos();
            let name = self.id()?;
            let (ty, open) = self.dims(t)?;
            if open { return self.err("a local array needs a size"); }
            if ty == Ty::Void { return self.err("a variable cannot be void"); }
            if self.eat("=") {
                if matches!(ty, Ty::Arr(..) | Ty::Struct(_)) { return self.err("local arrays and structs cannot have starting values; make it global or fill it in yourself"); }
                let e = self.assign()?;
                let e = self.convert(e, &ty)?;
                if let (true, K::Num(v)) = (konst, &e.k) { let c = Name::Const(*v, e.ty.clone()); self.names.last_mut().unwrap().insert(name, c); }
                else {
                    let k = self.declare(name, ty.clone(), pos)?;
                    self.locals[k].weight += self.weight;
                    out.push(S::Expr(E { k: K::Assign(Box::new(E { k: K::Local(k, 0), ty: ty.clone(), pos }), Box::new(e)), ty, pos }));
                }
            } else { self.declare(name, ty, pos)?; }
            if !self.eat(",") { break; }
        }
        self.want(";")?;
        Ok(S::Block(out))
    }

    // ---- expressions
    fn decay(&self, e: E) -> E {
        if let Ty::Arr(el, _) = &e.ty { let ty = Ty::Ptr(el.clone()); let pos = e.pos; return self.addr_of(e, ty, pos); }
        e
    }
    fn addr_of(&self, e: E, ty: Ty, pos: u32) -> E { if let K::Deref(p) = e.k { E { k: p.k, ty, pos } } else { E { k: K::Addr(Box::new(e)), ty, pos } } }
    fn scalar(&self, e: E) -> Res<E> {
        let e = self.decay(e);
        if e.ty.is_int() || e.ty.is_ptr() { Ok(e) } else { Err(Error { pos: e.pos, msg: format!("a {} cannot be used as a value here", self.show_ty(&e.ty)) }) }
    }
    /// Make `e` acceptable where a `t` is needed.
    fn convert(&self, e: E, t: &Ty) -> Res<E> {
        let e = self.scalar(e)?;
        let pos = e.pos;
        let bad = |m: String| Err(Error { pos, msg: m });
        match (t, &e.ty) {
            (Ty::Ptr(a), Ty::Ptr(b)) if a != b && **a != Ty::Void && **b != Ty::Void => bad(format!("expected {}, found {}; add a cast if you mean it", self.show_ty(t), self.show_ty(&e.ty))),
            (Ty::Ptr(_), x) if x.is_int() && !matches!(e.k, K::Num(0)) => bad(format!("expected {}, found a number; add a cast if you mean it", self.show_ty(t))),
            (x, Ty::Ptr(_)) if x.is_int() => bad(format!("expected a number, found {}; add a cast if you mean it", self.show_ty(&e.ty))),
            _ => Ok(self.cast(e, t)),
        }
    }
    fn cast(&self, e: E, t: &Ty) -> E {
        let pos = e.pos;
        if let (K::Num(v), true) = (&e.k, t.is_int() || t.is_ptr()) {
            let v = match t { Ty::Char => *v as u8 as i32, Ty::Short => *v as i16 as i32, _ => *v };
            return E { k: K::Num(v), ty: t.clone(), pos };
        }
        let fits = e.ty == *t || (*t == Ty::Short && e.ty == Ty::Char);
        if matches!(t, Ty::Char | Ty::Short) && !fits { E { k: K::Trunc(Box::new(e)), ty: t.clone(), pos } } else { retype(e, t.clone()) }
    }
    fn mark(&mut self, e: &E) { if let K::Local(k, _) = &e.k { self.locals[*k].in_memory = true; } }

    fn expr(&mut self) -> Res<E> {
        let mut e = self.assign()?;
        while self.at(",") { let pos = self.pos(); self.i += 1; let b = self.assign()?; let ty = b.ty.clone(); e = E { k: K::Cond(Box::new(E { k: K::OrOr(Box::new(e), Box::new(num(1, pos))), ty: Ty::Int, pos }), Box::new(b.clone()), Box::new(b)), ty, pos }; }
        Ok(e)
    }
    fn place(&self, e: &E) -> Res<()> {
        if !matches!(e.k, K::Local(..) | K::Global(..) | K::Deref(_)) { return Err(Error { pos: e.pos, msg: "the left side has to be a variable or a place in memory".into() }); }
        if !(e.ty.is_int() || e.ty.is_ptr()) { return Err(Error { pos: e.pos, msg: format!("a whole {} cannot be assigned; copy it piece by piece", self.show_ty(&e.ty)) }); }
        Ok(())
    }
    fn assign(&mut self) -> Res<E> {
        let l = self.ternary()?;
        let pos = self.pos();
        if self.eat("=") {
            self.place(&l)?;
            let r = self.assign()?;
            let r = self.convert(r, &l.ty)?;
            let ty = l.ty.clone();
            return Ok(E { k: K::Assign(Box::new(l), Box::new(r)), ty, pos });
        }
        let ops = [("+=", Op::Add), ("-=", Op::Sub), ("*=", Op::Mul), ("/=", Op::Div), ("%=", Op::Mod), ("&=", Op::And), ("|=", Op::Or), ("^=", Op::Xor), ("<<=", Op::Shl), (">>=", Op::Shr)];
        for (t, op) in ops { if self.eat(t) { self.place(&l)?; let r = self.assign()?; return self.update(op, l, r, false, pos); } }
        Ok(l)
    }
    fn update(&mut self, op: Op, l: E, r: E, old: bool, pos: u32) -> Res<E> {
        let mut r = self.scalar(r)?;
        if let Ty::Ptr(t) = &l.ty {
            if !matches!(op, Op::Add | Op::Sub) || !r.ty.is_int() { return Err(Error { pos, msg: "a pointer can only have numbers added or subtracted".into() }); }
            let s = self.size(t);
            r = self.bin(Op::Mul, r, num(s as i32, pos), pos)?;
        } else if r.ty.is_ptr() { return Err(Error { pos, msg: "a pointer cannot be used in this sum".into() }); }
        let ty = l.ty.clone();
        Ok(E { k: K::Update(op, Box::new(l), Box::new(r), old), ty, pos })
    }
    fn ternary(&mut self) -> Res<E> {
        let c = self.binary(0)?;
        let pos = self.pos();
        if !self.eat("?") { return Ok(c); }
        let c = self.scalar(c)?;
        let a = self.assign()?;
        let a = self.scalar(a)?;
        self.want(":")?;
        let b = self.ternary()?;
        let b = self.scalar(b)?;
        if let K::Num(v) = c.k { return Ok(if v != 0 { a } else { b }); }
        let ty = if a.ty.is_ptr() { a.ty.clone() } else if b.ty.is_ptr() { b.ty.clone() } else if a.ty == Ty::Uint || b.ty == Ty::Uint { Ty::Uint } else { Ty::Int };
        Ok(E { k: K::Cond(Box::new(c), Box::new(a), Box::new(b)), ty, pos })
    }
    fn binary(&mut self, lvl: usize) -> Res<E> {
        const L: &[&[&str]] = &[&["||"], &["&&"], &["|"], &["^"], &["&"], &["==", "!="], &["<", ">", "<=", ">="], &["<<", ">>"], &["+", "-"], &["*", "/", "%"]];
        if lvl == L.len() { return self.unary(); }
        let mut a = self.binary(lvl + 1)?;
        while let Some(o) = L[lvl].iter().find(|o| self.at(o)) {
            let pos = self.pos();
            self.i += 1;
            let b = self.binary(lvl + 1)?;
            let (x, y) = (self.scalar(a)?, self.scalar(b)?);
            a = match *o {
                "||" | "&&" => {
                    let and = *o == "&&";
                    if let K::Num(v) = x.k { if (v != 0) == and { let z = num(0, pos); self.bin(Op::Ne, y, z, pos)? } else { num(!and as i32, pos) } }
                    else { E { k: if and { K::AndAnd(Box::new(x), Box::new(y)) } else { K::OrOr(Box::new(x), Box::new(y)) }, ty: Ty::Int, pos } }
                }
                ">" => self.bin(Op::Lt, y, x, pos)?,
                ">=" => self.bin(Op::Le, y, x, pos)?,
                _ => { let op = match *o { "|" => Op::Or, "^" => Op::Xor, "&" => Op::And, "==" => Op::Eq, "!=" => Op::Ne, "<" => Op::Lt, "<=" => Op::Le, "<<" => Op::Shl, ">>" => Op::Shr, "+" => Op::Add, "-" => Op::Sub, "*" => Op::Mul, "/" => Op::Div, _ => Op::Mod }; self.bin(op, x, y, pos)? }
            };
        }
        Ok(a)
    }
    /// Build a binary operation: check types, scale pointer sums, fold constants, and move constants to the right.
    fn bin(&self, op: Op, a: E, b: E, pos: u32) -> Res<E> {
        let bad = |m: &str| Err(Error { pos, msg: m.into() });
        let mk = |op, a, b, ty| E { k: K::Bin(op, Box::new(a), Box::new(b)), ty, pos };
        match (op, &a.ty, &b.ty) {
            (Op::Add | Op::Sub, Ty::Ptr(t), y) if y.is_int() => {
                let ty = a.ty.clone();
                let b = self.bin(Op::Mul, b, num(self.size(t) as i32, pos), pos)?;
                let b = if op == Op::Sub { self.bin(Op::Sub, num(0, pos), b, pos)? } else { b };
                return Ok(self.offset(a, b, ty, pos));
            }
            (Op::Add, x, Ty::Ptr(_)) if x.is_int() => return self.bin(op, b, a, pos),
            (Op::Sub, Ty::Ptr(x), Ty::Ptr(y)) if x == y => { let s = self.size(x) as i32; let d = mk(Op::Sub, a, b, Ty::Int); return self.bin(Op::Div, d, num(s, pos), pos); }
            (Op::Eq | Op::Ne | Op::Lt | Op::Le, Ty::Ptr(_), y) if y.is_ptr() || matches!(b.k, K::Num(0)) => {}
            (Op::Eq | Op::Ne, x, Ty::Ptr(_)) if x.is_int() && matches!(a.k, K::Num(0)) => {}
            (_, x, y) if x.is_int() && y.is_int() => {}
            _ => return bad("these two types do not work together with this operator"),
        }
        let uns = a.ty.unsigned() || (b.ty.unsigned() && !matches!(op, Op::Shl | Op::Shr));
        let cmp = matches!(op, Op::Eq | Op::Ne | Op::Lt | Op::Le);
        let ty = if uns && !cmp { Ty::Uint } else { Ty::Int };
        if let (K::Num(x), K::Num(y)) = (&a.k, &b.k) {
            let (x, y) = (*x, *y);
            let (ux, uy) = (x as u32, y as u32);
            let v = match op {
                Op::Add => x.wrapping_add(y), Op::Sub => x.wrapping_sub(y), Op::Mul => x.wrapping_mul(y),
                Op::Div | Op::Mod if y == 0 => return bad("this divides by zero"),
                Op::Div => if uns { (ux / uy) as i32 } else { x.wrapping_div(y) }, Op::Mod => if uns { (ux % uy) as i32 } else { x.wrapping_rem(y) },
                Op::And => x & y, Op::Or => x | y, Op::Xor => x ^ y, Op::Shl => x.wrapping_shl(uy), Op::Shr => if uns { ux.wrapping_shr(uy) as i32 } else { x.wrapping_shr(uy) },
                Op::Eq => (x == y) as i32, Op::Ne => (x != y) as i32, Op::Lt => if uns { (ux < uy) as i32 } else { (x < y) as i32 }, Op::Le => if uns { (ux <= uy) as i32 } else { (x <= y) as i32 },
            };
            return Ok(E { k: K::Num(v), ty, pos });
        }
        if matches!(a.k, K::Num(_)) && matches!(op, Op::Add | Op::Mul | Op::And | Op::Or | Op::Xor | Op::Eq | Op::Ne) { return self.bin(op, b, a, pos); }
        if let K::Num(y) = b.k {
            match (op, y) {
                (Op::Add | Op::Sub | Op::Or | Op::Xor | Op::Shl | Op::Shr, 0) | (Op::Mul | Op::Div, 1) => return Ok(retype(a, ty)),
                (Op::Div | Op::Mod, 0) => return bad("this divides by zero"),
                (Op::Sub, y) => return self.bin(Op::Add, a, num(y.wrapping_neg(), pos), pos).map(|e| E { ty, ..e }),
                (Op::Add, y) => if let K::Bin(Op::Add, p, q) = &a.k { if let K::Num(z) = q.k { return Ok(mk(Op::Add, (**p).clone(), num(z.wrapping_add(y), pos), ty)); } },
                _ => {}
            }
        }
        Ok(mk(op, a, b, ty))
    }
    /// Pointer + byte offset, folding what is known now so that `a[3].x` costs nothing.
    fn offset(&self, a: E, b: E, ty: Ty, pos: u32) -> E {
        if let K::Num(n) = b.k {
            if n == 0 { return E { ty, ..a }; }
            match &a.k {
                K::Addr(p) => match &p.k {
                    K::Global(s, o) => return E { k: K::Addr(Box::new(E { k: K::Global(s.clone(), o + n), ty: p.ty.clone(), pos })), ty, pos },
                    K::Local(l, o) => return E { k: K::Addr(Box::new(E { k: K::Local(*l, o + n), ty: p.ty.clone(), pos })), ty, pos },
                    _ => {}
                },
                K::Num(v) => return E { k: K::Num(v.wrapping_add(n)), ty, pos },
                K::Bin(Op::Add, x, y) => if let K::Num(m) = y.k { let s = num(m.wrapping_add(n), pos); return E { k: K::Bin(Op::Add, x.clone(), Box::new(s)), ty, pos }; },
                _ => {}
            }
        } else if let K::Bin(Op::Add, x, y) = &a.k {
            // keep the constant outermost: (p + 4) + i  ->  (p + i) + 4
            if let K::Num(m) = y.k { let inner = self.offset((**x).clone(), b, ty.clone(), pos); return self.offset(inner, num(m, pos), ty, pos); }
        } else if let K::Bin(Op::Add, x, y) = &b.k {
            if let K::Num(m) = y.k { let inner = self.offset(a, (**x).clone(), ty.clone(), pos); return self.offset(inner, num(m, pos), ty, pos); }
        }
        E { k: K::Bin(Op::Add, Box::new(a), Box::new(b)), ty, pos }
    }
    fn deref(&self, p: E, pos: u32) -> Res<E> {
        let Ty::Ptr(t) = p.ty.clone() else { return Err(Error { pos, msg: format!("only a pointer or array can be used this way, not {}", self.show_ty(&p.ty)) }) };
        if *t == Ty::Void { return Err(Error { pos, msg: "a void* has to be cast to another pointer type first".into() }); }
        if let K::Addr(q) = p.k { return Ok(E { k: q.k, ty: (*t).clone(), pos }); }
        Ok(E { k: K::Deref(Box::new(p)), ty: (*t).clone(), pos })
    }
    fn unary(&mut self) -> Res<E> {
        let pos = self.pos();
        if self.eat("-") { let e = self.unary()?; let e = self.scalar(e)?; return self.bin(Op::Sub, num(0, pos), e, pos); }
        if self.eat("+") { return self.unary(); }
        if self.eat("~") { let e = self.unary()?; let e = self.scalar(e)?; return self.bin(Op::Xor, e, num(-1, pos), pos); }
        if self.eat("!") {
            let e = self.unary()?;
            let e = self.scalar(e)?;
            return Ok(match e.k { K::Num(v) => num((v == 0) as i32, pos), _ => E { k: K::Not(Box::new(e)), ty: Ty::Int, pos } });
        }
        if self.eat("*") { let e = self.unary()?; let e = self.decay(e); return self.deref(e, pos); }
        if self.eat("&") {
            let e = self.unary()?;
            if !matches!(e.k, K::Local(..) | K::Global(..) | K::Deref(_)) { return Err(Error { pos, msg: "& needs something that lives in memory".into() }); }
            self.mark(&e);
            let ty = Ty::Ptr(Rc::new(e.ty.clone()));
            return Ok(self.addr_of(e, ty, pos));
        }
        for (t, op) in [("++", Op::Add), ("--", Op::Sub)] { if self.eat(t) { let e = self.unary()?; self.place(&e)?; return self.update(op, e, num(1, pos), false, pos); } }
        if self.eat_id("sizeof") {
            self.want("(")?;
            let t = if self.is_type() { let (b, _) = self.base()?; let t = self.stars(b); self.dims(t)?.0 } else { self.expr()?.ty };
            self.want(")")?;
            return Ok(num(self.size(&t) as i32, pos));
        }
        if self.at("(") {
            self.i += 1;
            if self.is_type() {
                let (b, _) = self.base()?;
                let t = self.stars(b);
                self.want(")")?;
                let e = self.unary()?;
                if t == Ty::Void { return Ok(E { ty: Ty::Void, ..e }); }
                let e = self.scalar(e)?;
                return Ok(self.cast(e, &t));
            }
            self.i -= 1;
        }
        self.postfix()
    }
    fn postfix(&mut self) -> Res<E> {
        let mut e = self.primary()?;
        loop {
            let pos = self.pos();
            if self.eat("[") {
                let i = self.expr()?;
                self.want("]")?;
                let (a, i) = (self.decay(e), self.scalar(i)?);
                if !a.ty.is_ptr() { return Err(Error { pos, msg: "[ ] needs an array or a pointer in front of it".into() }); }
                if !i.ty.is_int() { return Err(Error { pos, msg: "the index has to be a number".into() }); }
                let s = self.bin(Op::Add, a, i, pos)?;
                e = self.deref(s, pos)?;
            } else if self.at(".") || self.at("->") {
                let arrow = self.at("->");
                self.i += 1;
                if arrow { let p = self.decay(e); e = self.deref(p, pos)?; }
                let f = self.id()?;
                let Ty::Struct(k) = e.ty else { return Err(Error { pos, msg: format!("a {} has no parts, so `.{f}` means nothing here", self.show_ty(&e.ty)) }) };
                let Some((_, t, off)) = self.structs[k].fields.iter().find(|x| x.0 == f).cloned() else { return Err(Error { pos, msg: format!("struct {} has no `{f}`", self.structs[k].name) }) };
                let bp = self.addr_of(e, Ty::Ptr(Rc::new(Ty::Char)), pos);
                let pt = self.offset(bp, num(off as i32, pos), Ty::Ptr(Rc::new(t)), pos);
                e = self.deref(pt, pos)?;
            } else if self.at("++") || self.at("--") {
                let op = if self.at("++") { Op::Add } else { Op::Sub };
                self.i += 1;
                self.place(&e)?;
                e = self.update(op, e, num(1, pos), true, pos)?;
            } else { return Ok(e); }
        }
    }
    fn string(&mut self, s: Vec<u8>) -> String {
        if let Some(n) = self.strings.get(&s) { return n.clone(); }
        let name = format!(".str{}", self.strings.len());
        let mut init: Vec<Init> = s.iter().map(|b| Init::Val(1, *b as i32)).collect();
        init.push(Init::Val(1, 0));
        self.globals.push(Global { name: name.clone(), ty: Ty::Arr(Rc::new(Ty::Char), init.len() as u32), size: init.len() as u32, align: 1, init, pos: 0, uses: vec![] });
        self.strings.insert(s, name.clone());
        name
    }
    fn primary(&mut self) -> Res<E> {
        let pos = self.pos();
        self.clock += 1;
        match self.t[self.i].t.clone() {
            T::Num(v, u) => { self.i += 1; Ok(E { k: K::Num(v as u32 as i32), ty: if u { Ty::Uint } else { Ty::Int }, pos }) }
            T::Str(s) => {
                self.i += 1;
                let n = s.len() as u32 + 1;
                let name = self.string(s);
                Ok(E { k: K::Global(name, 0), ty: Ty::Arr(Rc::new(Ty::Char), n), pos })
            }
            T::P("(") => { self.i += 1; let e = self.expr()?; self.want(")")?; Ok(e) }
            T::Id(n) => {
                self.i += 1;
                if self.eat("(") {
                    let Some(sig) = self.sigs.get(&n).cloned() else { return Err(Error { pos, msg: format!("there is no function called `{n}`") }) };
                    let mut args = vec![];
                    while !self.at(")") {
                        let a = self.assign()?;
                        let Some(t) = sig.params.get(args.len()) else { return Err(Error { pos, msg: format!("`{n}` takes {} value{}, and this gives it more", sig.params.len(), if sig.params.len() == 1 { "" } else { "s" }) }) };
                        args.push(self.convert(a, t)?);
                        if !self.eat(",") { break; }
                    }
                    self.want(")")?;
                    if args.len() != sig.params.len() { return Err(Error { pos, msg: format!("`{n}` takes {} values, and this gives it {}", sig.params.len(), args.len()) }); }
                    self.calls.push(n.clone());
                    return Ok(E { k: K::Call(n, args), ty: sig.ret, pos });
                }
                match self.names.iter().rev().find_map(|s| s.get(&n)).cloned() {
                    Some(Name::Local(k)) => { self.locals[k].weight += self.weight; Ok(E { k: K::Local(k, 0), ty: self.locals[k].ty.clone(), pos }) }
                    Some(Name::Global(ty)) => Ok(E { k: K::Global(n, 0), ty, pos }),
                    Some(Name::Const(v, ty)) => Ok(E { k: K::Num(v), ty, pos }),
                    None => Err(Error { pos, msg: if self.sigs.contains_key(&n) { format!("`{n}` is a function; call it with ( )") } else { format!("`{n}` has not been declared") } }),
                }
            }
            _ => self.err(format!("expected a value, found {}", self.show())),
        }
    }
}
/// Change the type of a value. A place in memory keeps its own type inside, so it is still loaded with the right size.
fn retype(e: E, ty: Ty) -> E {
    let pos = e.pos;
    if matches!(e.k, K::Local(..) | K::Global(..) | K::Deref(_) | K::Trunc(_)) && e.ty != ty { E { k: K::Trunc(Box::new(e)), ty, pos } } else { E { ty, ..e } }
}
fn num(v: i32, pos: u32) -> E { E { k: K::Num(v), ty: Ty::Int, pos } }
