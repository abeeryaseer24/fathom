//! Machine code back to assembly text.
pub fn mnemonic(i: u32) -> &'static str {
    let f3 = (i >> 12 & 7) as usize;
    let alt = i >> 30 & 1 != 0;
    match i & 0x7f {
        0x37 => "lui", 0x17 => "auipc", 0x6f => "jal", 0x67 => "jalr",
        0x63 => ["beq", "bne", "?", "?", "blt", "bge", "bltu", "bgeu"][f3],
        0x03 => ["lb", "lh", "lw", "?", "lbu", "lhu", "?", "?"][f3],
        0x23 => ["sb", "sh", "sw", "?", "?", "?", "?", "?"][f3],
        0x13 => ["addi", "slli", "slti", "sltiu", "xori", if alt { "srai" } else { "srli" }, "ori", "andi"][f3],
        0x33 if i >> 25 & 0x5f == 0 => [if alt { "sub" } else { "add" }, "sll", "slt", "sltu", "xor", if alt { "sra" } else { "srl" }, "or", "and"][f3],
        0x0f => if f3 == 1 { "fence.i" } else { "fence" },
        0x73 if f3 == 0 => match i { 0x73 => "ecall", 0x100073 => "ebreak", 0x30200073 => "mret", 0x10500073 => "wfi", _ => "?" },
        0x73 => ["?", "csrrw", "csrrs", "csrrc", "?", "csrrwi", "csrrsi", "csrrci"][f3],
        _ => "?",
    }
}
pub const ABI: [&str; 32] = ["zero", "ra", "sp", "gp", "tp", "t0", "t1", "t2", "s0", "s1", "a0", "a1", "a2", "a3", "a4", "a5", "a6", "a7",
    "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9", "s10", "s11", "t3", "t4", "t5", "t6"];
pub fn csr_name(n: u32) -> String {
    match n { 0x300 => "mstatus", 0x301 => "misa", 0x304 => "mie", 0x305 => "mtvec", 0x340 => "mscratch", 0x341 => "mepc", 0x342 => "mcause", 0x343 => "mtval", 0x344 => "mip",
        0xf11 => "mvendorid", 0xf12 => "marchid", 0xf13 => "mimpid", 0xf14 => "mhartid", _ => return format!("0x{n:x}") }.into()
}

/// `label` turns an address into text, so callers can show names for jump targets.
pub fn disasm(i: u32, pc: u32, label: &dyn Fn(u32) -> String) -> String {
    let m = mnemonic(i);
    if m == "?" { return format!(".word 0x{i:08x}"); }
    let r = |k: u32| ABI[(i >> k & 31) as usize];
    let imm = crate::fast::decode(i).1 as i32;
    match i & 0x7f {
        0x37 | 0x17 => format!("{m} {}, 0x{:x}", r(7), i >> 12),
        0x6f if r(7) == "zero" => format!("j {}", label(pc.wrapping_add(imm as u32))),
        0x6f => format!("{m} {}, {}", r(7), label(pc.wrapping_add(imm as u32))),
        0x67 if i == 0x8067 => "ret".into(),
        0x67 | 0x03 => format!("{m} {}, {imm}({})", r(7), r(15)),
        0x63 => format!("{m} {}, {}, {}", r(15), r(20), label(pc.wrapping_add(imm as u32))),
        0x23 => format!("{m} {}, {imm}({})", r(20), r(15)),
        0x13 if i == 0x13 => "nop".into(),
        0x13 if i >> 12 & 7 == 0 && r(15) == "zero" => format!("li {}, {imm}", r(7)),
        0x13 if i >> 12 & 7 == 0 && imm == 0 => format!("mv {}, {}", r(7), r(15)),
        0x13 if matches!(i >> 12 & 7, 1 | 5) => format!("{m} {}, {}, {}", r(7), r(15), i >> 20 & 31),
        0x13 => format!("{m} {}, {}, {imm}", r(7), r(15)),
        0x33 => format!("{m} {}, {}, {}", r(7), r(15), r(20)),
        0x73 if i >> 12 & 7 != 0 => {
            let src = if i >> 14 & 1 != 0 { (i >> 15 & 31).to_string() } else { r(15).to_string() };
            format!("{m} {}, {}, {src}", r(7), csr_name(i >> 20))
        }
        _ => m.into(),
    }
}
