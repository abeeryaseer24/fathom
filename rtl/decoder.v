// Decoder: 32 instruction bits in, control signals and the immediate out.
module decoder (
    input  wire [31:0] instr,
    output wire [4:0]  rs1, rs2, rd,
    output wire        use_rs1, use_rs2,
    output reg  [31:0] imm,
    output wire [3:0]  alu_op,     // {alternate, funct3}
    output wire [1:0]  a_sel,      // 0 rs1, 1 pc, 2 zero
    output wire [1:0]  b_sel,      // 0 rs2, 1 imm, 2 four
    output wire        reg_wen,
    output wire        is_load, is_store, is_branch, is_jal, is_jalr,
    output wire        is_csr, is_ecall, is_ebreak, is_mret, is_fencei,
    output wire        illegal
);
    wire [6:0] op = instr[6:0];
    wire [2:0] f3 = instr[14:12];
    wire [6:0] f7 = instr[31:25];
    assign rd  = instr[11:7];
    assign rs1 = instr[19:15];
    assign rs2 = instr[24:20];

    wire op_lui    = op == 7'b0110111;
    wire op_auipc  = op == 7'b0010111;
    wire op_jal    = op == 7'b1101111;
    wire op_jalr   = op == 7'b1100111;
    wire op_branch = op == 7'b1100011;
    wire op_load   = op == 7'b0000011;
    wire op_store  = op == 7'b0100011;
    wire op_imm    = op == 7'b0010011;
    wire op_reg    = op == 7'b0110011;
    wire op_fence  = op == 7'b0001111;
    wire op_system = op == 7'b1110011;

    wire f7_zero = f7 == 7'b0000000;
    wire f7_alt  = f7 == 7'b0100000;
    wire shift   = f3 == 3'b001 || f3 == 3'b101;

    wire ok_branch = op_branch && f3[2:1] != 2'b01;
    wire ok_load   = op_load   && f3 != 3'b011 && f3 != 3'b110 && f3 != 3'b111;
    wire ok_store  = op_store  && (f3 == 3'b000 || f3 == 3'b001 || f3 == 3'b010);
    wire ok_imm    = op_imm    && (!shift || f7_zero || (f7_alt && f3[2]));
    wire ok_reg    = op_reg    && (f7_zero || (f7_alt && (f3 == 3'b000 || f3 == 3'b101)));
    wire ok_jalr   = op_jalr   && f3 == 3'b000;
    wire ok_fence  = op_fence  && f3[2:1] == 2'b00;

    wire priv      = op_system && f3 == 3'b000 && instr[19:7] == 13'd0;
    assign is_ecall  = priv && instr[31:20] == 12'h000;
    assign is_ebreak = priv && instr[31:20] == 12'h001;
    assign is_mret   = priv && instr[31:20] == 12'h302;
    wire   is_wfi    = priv && instr[31:20] == 12'h105;   // allowed to be a no-op
    assign is_csr    = op_system && f3[1:0] != 2'b00;

    assign is_load   = ok_load;
    assign is_store  = ok_store;
    assign is_branch = ok_branch;
    assign is_jal    = op_jal;
    assign is_jalr   = ok_jalr;
    assign is_fencei = ok_fence && f3[0];

    assign illegal = !(op_lui || op_auipc || op_jal || ok_jalr || ok_branch || ok_load ||
                       ok_store || ok_imm || ok_reg || ok_fence || is_ecall || is_ebreak ||
                       is_mret || is_wfi || is_csr);

    assign reg_wen = op_lui || op_auipc || op_jal || ok_jalr || ok_load || ok_imm || ok_reg || is_csr;
    assign use_rs1 = ok_jalr || ok_branch || ok_load || ok_store || ok_imm || ok_reg || (is_csr && !f3[2]);
    assign use_rs2 = ok_branch || ok_store || ok_reg;

    assign alu_op = (ok_reg || ok_imm) ? {instr[30] && (ok_reg || f3 == 3'b101), f3} : 4'b0000;
    assign a_sel  = op_lui ? 2'd2 : (op_auipc || op_jal || ok_jalr || is_fencei) ? 2'd1 : 2'd0;
    assign b_sel  = (op_jal || ok_jalr || is_fencei) ? 2'd2 : ok_reg ? 2'd0 : 2'd1;

    always @* begin
        if (op_lui || op_auipc) imm = {instr[31:12], 12'd0};
        else if (op_jal)    imm = {{12{instr[31]}}, instr[19:12], instr[20], instr[30:21], 1'b0};
        else if (op_branch) imm = {{20{instr[31]}}, instr[7], instr[30:25], instr[11:8], 1'b0};
        else if (op_store)  imm = {{21{instr[31]}}, instr[30:25], instr[11:7]};
        else                imm = {{21{instr[31]}}, instr[30:20]};
    end
endmodule
