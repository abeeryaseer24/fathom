// Pipeline register between Execute and Memory.
module ex_mem (
    input  wire        clk, rst, valid, wen, is_load,
    input  wire [31:0] pc, result,
    input  wire [4:0]  rd,
    input  wire [2:0]  funct3,
    output reg         mem_valid, mem_wen, mem_is_load,
    output reg  [31:0] mem_pc, mem_result,
    output reg  [4:0]  mem_rd,
    output reg  [2:0]  mem_funct3
);
    always @(posedge clk) begin
        mem_valid <= valid && !rst;
        mem_wen <= wen; mem_is_load <= is_load; mem_pc <= pc;
        mem_result <= result; mem_rd <= rd; mem_funct3 <= funct3;
    end
    initial begin
        mem_valid = 0; mem_wen = 0; mem_is_load = 0; mem_pc = 0; mem_result = 0; mem_rd = 0; mem_funct3 = 0;
    end
endmodule
