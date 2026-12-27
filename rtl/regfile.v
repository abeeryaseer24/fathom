// 31 registers of 32 bits (x0 is always zero), two read ports, one write port.
// A register being written this cycle is passed straight to the readers.
module regfile (
    input  wire        clk,
    input  wire        wen,
    input  wire [4:0]  waddr,
    input  wire [31:0] wdata,
    input  wire [4:0]  raddr1, raddr2,
    output wire [31:0] rdata1, rdata2
);
    wire [32*32-1:0] q;
    assign q[31:0] = 32'd0;
    genvar i;
    generate
        for (i = 1; i < 32; i = i + 1) begin : x
            reg [31:0] r;
            always @(posedge clk) if (wen && waddr == i) r <= wdata;
            initial r = 0;
            assign q[32*i +: 32] = r;
        end
    endgenerate
    wire hit1 = wen && waddr == raddr1 && raddr1 != 5'd0;
    wire hit2 = wen && waddr == raddr2 && raddr2 != 5'd0;
    assign rdata1 = hit1 ? wdata : q[{raddr1, 5'd0} +: 32];
    assign rdata2 = hit2 ? wdata : q[{raddr2, 5'd0} +: 32];
endmodule
