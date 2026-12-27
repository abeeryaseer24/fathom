// Plumb: a five-stage RV32I processor with its on-chip devices.
// Everything that changes the outside world (stores, traps, jumps, CSR writes)
// happens in Execute, so nothing ever has to be undone.
module plumb (
    input  wire        clk, rst,
    output wire [31:0] imem_addr,
    input  wire [31:0] imem_rdata,
    output wire        dmem_en,
    output wire [31:0] dmem_addr,
    output wire [31:0] dmem_wdata,
    output wire [3:0]  dmem_wstrb,
    input  wire [31:0] dmem_rdata,
    input  wire [15:0] buttons,
    input  wire        key_strobe,
    input  wire [7:0]  key_code,
    input  wire        frame_tick,
    output wire        video_page,
    // what finished this cycle, for checking
    output wire        wb_valid,
    output wire        wb_wen,
    output wire [31:0] wb_pc,
    output wire [4:0]  wb_rd,
    output wire [31:0] wb_data
);
    wire stall, redirect;

    // ---- Fetch
    wire [31:0] pc, target;
    fetch u_fetch (.clk(clk), .rst(rst), .stall(stall), .redirect(redirect), .target(target), .pc(pc), .next_pc(imem_addr));

    wire        id_valid;
    wire [31:0] id_pc, id_instr;
    if_id u_if_id (.clk(clk), .rst(rst), .stall(stall && !redirect), .flush(redirect), .pc(pc), .instr(imem_rdata),
                   .id_valid(id_valid), .id_pc(id_pc), .id_instr(id_instr));

    // ---- Decode
    wire [4:0]  rs1, rs2, rd;
    wire        use_rs1, use_rs2, reg_wen, is_load, is_store, is_branch, is_jal, is_jalr;
    wire        is_csr, is_ecall, is_ebreak, is_mret, is_fencei, illegal;
    wire [31:0] imm, rdata1, rdata2;
    wire [3:0]  alu_op;
    wire [1:0]  a_sel, b_sel;
    decoder u_decoder (.instr(id_instr), .rs1(rs1), .rs2(rs2), .rd(rd), .use_rs1(use_rs1), .use_rs2(use_rs2),
        .imm(imm), .alu_op(alu_op), .a_sel(a_sel), .b_sel(b_sel), .reg_wen(reg_wen),
        .is_load(is_load), .is_store(is_store), .is_branch(is_branch), .is_jal(is_jal), .is_jalr(is_jalr),
        .is_csr(is_csr), .is_ecall(is_ecall), .is_ebreak(is_ebreak), .is_mret(is_mret), .is_fencei(is_fencei),
        .illegal(illegal));

    regfile u_regfile (.clk(clk), .wen(wb_valid && wb_wen), .waddr(wb_rd), .wdata(wb_data),
        .raddr1(rs1), .raddr2(rs2), .rdata1(rdata1), .rdata2(rdata2));

    localparam W = 22;
    wire [W-1:0] ctl = {alu_op, a_sel, b_sel, id_instr[14:12], reg_wen, is_load, is_store, is_branch, is_jal, is_jalr,
                        is_csr, is_ecall, is_ebreak, is_mret, illegal};
    wire         ex_valid, ex_fencei;
    wire [31:0]  ex_pc, ex_a, ex_b, ex_imm;
    wire [4:0]   ex_rs1, ex_rs2, ex_rd;
    wire [W-1:0] ex_ctl;
    id_ex #(.W(W + 1)) u_id_ex (.clk(clk), .rst(rst), .bubble(stall || redirect), .valid(id_valid),
        .pc(id_pc), .a(rdata1), .b(rdata2), .imm(imm), .rs1(rs1), .rs2(rs2), .rd(rd), .ctl({is_fencei, ctl}),
        .ex_valid(ex_valid), .ex_pc(ex_pc), .ex_a(ex_a), .ex_b(ex_b), .ex_imm(ex_imm),
        .ex_rs1(ex_rs1), .ex_rs2(ex_rs2), .ex_rd(ex_rd), .ex_ctl({ex_fencei, ex_ctl}));

    // ---- Execute
    wire [3:0] ex_op;
    wire [1:0] ex_asel, ex_bsel;
    wire [2:0] ex_f3;
    wire       ex_wen, ex_load, ex_store, ex_branch, ex_jal, ex_jalr, ex_csr, ex_ecall, ex_ebreak, ex_mret, ex_illegal;
    assign {ex_op, ex_asel, ex_bsel, ex_f3, ex_wen, ex_load, ex_store, ex_branch, ex_jal, ex_jalr,
            ex_csr, ex_ecall, ex_ebreak, ex_mret, ex_illegal} = ex_ctl;

    hazard u_hazard (.id_valid(id_valid), .rs1(rs1), .rs2(rs2), .use_rs1(use_rs1), .use_rs2(use_rs2),
        .ex_valid(ex_valid), .ex_is_load(ex_load), .ex_rd(ex_rd), .stall(stall));

    wire        mem_valid, mem_wen, mem_is_load;
    wire [31:0] mem_pc, mem_result, fa, fb;
    wire [4:0]  mem_rd;
    wire [2:0]  mem_funct3;
    forward u_forward (.rs1(ex_rs1), .rs2(ex_rs2), .ex_a(ex_a), .ex_b(ex_b),
        .mem_fwd(mem_valid && mem_wen), .mem_rd(mem_rd), .mem_result(mem_result),
        .wb_fwd(wb_valid && wb_wen), .wb_rd(wb_rd), .wb_data(wb_data), .a(fa), .b(fb));

    wire [31:0] alu_a = ex_asel[1] ? 32'd0 : ex_asel[0] ? ex_pc : fa;
    wire [31:0] alu_b = ex_bsel[1] ? 32'd4 : ex_bsel[0] ? ex_imm : fb;
    wire [31:0] alu_sum, alu_y;
    alu u_alu (.op(ex_op), .a(alu_a), .b(alu_b), .sum(alu_sum), .y(alu_y));

    wire        taken;
    wire [31:0] br_target;
    branch u_branch (.pc(ex_pc), .a(fa), .b(fb), .imm(ex_imm), .funct3(ex_f3),
        .is_branch(ex_branch), .is_jal(ex_jal), .is_jalr(ex_jalr), .taken(taken), .target(br_target));

    wire [3:0] mask;
    wire       misaligned;
    store_align u_store_align (.addr(alu_sum[1:0]), .size(ex_f3[1:0]), .data(fb),
        .wdata(dmem_wdata), .mask(mask), .misaligned(misaligned));

    wire [31:0] csr_rdata, mtvec, mepc;
    wire        csr_bad, take_timer, take_key, irq_timer, irq_key;
    wire        bad_jump = taken && br_target[1];
    wire        bad_mem  = (ex_load || ex_store) && misaligned;
    wire        irq      = take_timer || take_key;
    wire        trap     = ex_valid && (irq || ex_illegal || csr_bad || ex_ecall || ex_ebreak || bad_jump || bad_mem);
    wire [4:0]  cause    = take_key   ? 5'h1B : take_timer ? 5'h17 :
                           (ex_illegal || csr_bad) ? 5'd2 : ex_ecall ? 5'd11 : ex_ebreak ? 5'd3 :
                           bad_jump ? 5'd0 : ex_load ? 5'd4 : 5'd6;
    wire [31:0] tval     = irq || ex_illegal || csr_bad ? 32'd0 : bad_jump ? br_target : bad_mem ? alu_sum : ex_ebreak ? ex_pc : 32'd0;
    wire        commit   = ex_valid && !trap;

    csr u_csr (.clk(clk), .rst(rst), .en(ex_csr), .addr(ex_imm[11:0]), .funct3(ex_f3), .rs1_field(ex_rs1),
        .rs1_val(fa), .rdata(csr_rdata), .bad(csr_bad), .trap(trap), .mret(commit && ex_mret), .commit(commit),
        .cause(cause), .epc(ex_pc), .tval(tval), .irq_timer(irq_timer), .irq_key(irq_key),
        .take_timer(take_timer), .take_key(take_key), .mtvec(mtvec), .mepc(mepc));

    assign redirect = ex_valid && (trap || taken || ex_mret || ex_fencei);
    // fence.i restarts fetch at the next instruction; the decoder has the ALU work out pc+4 for it.
    assign target   = trap ? mtvec : ex_mret ? mepc : ex_fencei ? alu_sum : br_target;

    assign dmem_en    = commit && (ex_load || ex_store);
    assign dmem_addr  = alu_sum;
    assign dmem_wstrb = (commit && ex_store) ? mask : 4'd0;

    ex_mem u_ex_mem (.clk(clk), .rst(rst), .valid(commit), .wen(ex_wen), .is_load(ex_load), .pc(ex_pc),
        .result(ex_csr ? csr_rdata : alu_y), .rd(ex_rd), .funct3(ex_f3),
        .mem_valid(mem_valid), .mem_wen(mem_wen), .mem_is_load(mem_is_load), .mem_pc(mem_pc),
        .mem_result(mem_result), .mem_rd(mem_rd), .mem_funct3(mem_funct3));

    // ---- Memory
    wire [31:0] io_rdata, mem_out;
    wire        io_rsel;
    io u_io (.clk(clk), .rst(rst), .sel(dmem_en && alu_sum[31:28] == 4'h2), .we(&dmem_wstrb), .addr(alu_sum[4:2]),
        .wdata(dmem_wdata), .rdata(io_rdata), .rsel(io_rsel), .buttons(buttons), .key_strobe(key_strobe),
        .key_code(key_code), .frame_tick(frame_tick), .irq_timer(irq_timer), .irq_key(irq_key), .video_page(video_page));
    load_align u_load_align (.addr(mem_result[1:0]), .funct3(mem_funct3), .is_load(mem_is_load),
        .word(io_rsel ? io_rdata : dmem_rdata), .result(mem_result), .out(mem_out));
    mem_wb u_mem_wb (.clk(clk), .rst(rst), .valid(mem_valid), .wen(mem_wen), .pc(mem_pc), .data(mem_out), .rd(mem_rd),
        .wb_valid(wb_valid), .wb_wen(wb_wen), .wb_pc(wb_pc), .wb_data(wb_data), .wb_rd(wb_rd));
endmodule
