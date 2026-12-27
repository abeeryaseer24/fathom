// Pipeline register between Memory and Write-back.
module mem_wb (
    input  wire        clk, rst, valid, wen,
    input  wire [31:0] pc, data,
    input  wire [4:0]  rd,
    output reg         wb_valid, wb_wen,
    output reg  [31:0] wb_pc, wb_data,
    output reg  [4:0]  wb_rd
);
    always @(posedge clk) begin
        wb_valid <= valid && !rst;
        wb_wen <= wen; wb_pc <= pc; wb_data <= data; wb_rd <= rd;
    end
    initial begin wb_valid = 0; wb_wen = 0; wb_pc = 0; wb_data = 0; wb_rd = 0; end
endmodule
