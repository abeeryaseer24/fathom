// Forwarding: if a newer value for this register is still in the pipeline, use it.
module forward (
    input  wire [4:0]  rs1, rs2,
    input  wire [31:0] ex_a, ex_b,
    input  wire        mem_fwd,          // Memory stage holds a finished result
    input  wire [4:0]  mem_rd,
    input  wire [31:0] mem_result,
    input  wire        wb_fwd,
    input  wire [4:0]  wb_rd,
    input  wire [31:0] wb_data,
    output wire [31:0] a, b
);
    wire m1 = mem_fwd && mem_rd == rs1 && rs1 != 5'd0;
    wire m2 = mem_fwd && mem_rd == rs2 && rs2 != 5'd0;
    wire w1 = wb_fwd  && wb_rd  == rs1 && rs1 != 5'd0;
    wire w2 = wb_fwd  && wb_rd  == rs2 && rs2 != 5'd0;
    assign a = m1 ? mem_result : w1 ? wb_data : ex_a;
    assign b = m2 ? mem_result : w2 ? wb_data : ex_b;
endmodule
