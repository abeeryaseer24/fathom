// The same register file, kept in the FPGA's own memory blocks to save space.
// Those blocks need a clock edge to read, so they read on the falling edge, half a clock before the value is used.
module regfile (
    input  wire        clk,
    input  wire        wen,
    input  wire [4:0]  waddr,
    input  wire [31:0] wdata,
    input  wire [4:0]  raddr1, raddr2,
    output wire [31:0] rdata1, rdata2
);
    reg [31:0] a [0:31], b [0:31], qa, qb;
    integer i;
    initial for (i = 0; i < 32; i = i + 1) begin a[i] = 0; b[i] = 0; end
    always @(posedge clk) if (wen && waddr != 5'd0) begin a[waddr] <= wdata; b[waddr] <= wdata; end
    always @(negedge clk) begin qa <= a[raddr1]; qb <= b[raddr2]; end
    wire hit1 = wen && waddr == raddr1 && raddr1 != 5'd0;
    wire hit2 = wen && waddr == raddr2 && raddr2 != 5'd0;
    assign rdata1 = hit1 ? wdata : qa;
    assign rdata2 = hit2 ? wdata : qb;
endmodule
