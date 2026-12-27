// Fetch: holds the program counter and picks the next one.
// The instruction memory is synchronous, so next_pc goes out one cycle early
// and the instruction for `pc` is on imem_rdata while `pc` holds its address.
module fetch (
    input  wire        clk,
    input  wire        rst,
    input  wire        stall,
    input  wire        redirect,
    input  wire [31:0] target,
    output reg  [31:0] pc,
    output wire [31:0] next_pc
);
    wire [31:0] seq = pc + 32'd4;
    assign next_pc = rst      ? 32'd0 :
                     redirect ? target :
                     stall    ? pc : seq;
    always @(posedge clk) pc <= next_pc;
    initial pc = 0;
endmodule
