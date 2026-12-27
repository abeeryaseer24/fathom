// Pipeline register between Decode and Execute. W is the width of the control bundle.
module id_ex #(parameter W = 1) (
    input  wire         clk, rst, bubble, valid,
    input  wire [31:0]  pc, a, b, imm,
    input  wire [4:0]   rs1, rs2, rd,
    input  wire [W-1:0] ctl,
    output reg          ex_valid,
    output reg  [31:0]  ex_pc, ex_a, ex_b, ex_imm,
    output reg  [4:0]   ex_rs1, ex_rs2, ex_rd,
    output reg  [W-1:0] ex_ctl
);
    always @(posedge clk) begin
        ex_valid <= valid && !bubble && !rst;
        ex_pc <= pc;  ex_a <= a;  ex_b <= b;  ex_imm <= imm;
        ex_rs1 <= rs1; ex_rs2 <= rs2; ex_rd <= rd; ex_ctl <= ctl;
    end
    initial begin
        ex_valid = 0; ex_pc = 0; ex_a = 0; ex_b = 0; ex_imm = 0;
        ex_rs1 = 0; ex_rs2 = 0; ex_rd = 0; ex_ctl = 0;
    end
endmodule
