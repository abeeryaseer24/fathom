// Puts store data on the right byte lanes and spots misaligned addresses.
module store_align (
    input  wire [1:0]  addr,
    input  wire [1:0]  size,       // funct3[1:0]: 0 byte, 1 half, 2 word
    input  wire [31:0] data,
    output wire [31:0] wdata,
    output wire [3:0]  mask,
    output wire        misaligned
);
    assign wdata = size == 2'd0 ? {4{data[7:0]}} : size == 2'd1 ? {2{data[15:0]}} : data;
    assign mask  = size == 2'd0 ? (4'b0001 << addr) : size == 2'd1 ? (addr[1] ? 4'b1100 : 4'b0011) : 4'b1111;
    assign misaligned = (size == 2'd1 && addr[0]) || (size == 2'd2 && addr != 2'd0);
endmodule
