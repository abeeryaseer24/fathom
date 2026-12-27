// Arithmetic and logic unit. op = {alternate, funct3}, straight from the instruction.
module alu (
    input  wire [3:0]  op,
    input  wire [31:0] a, b,
    output wire [31:0] sum,      // a+b always, used as the memory address
    output reg  [31:0] y
);
    // One adder does add, subtract and both compares.
    wire        sub = op[3] || op[2:0] == 3'b010 || op[2:0] == 3'b011;
    wire [32:0] add = {1'b0, a} + {1'b0, b ^ {32{sub}}} + {32'd0, sub};
    wire        ltu = !add[32];
    wire        lt  = (a[31] ^ b[31]) ? a[31] : ltu;
    assign sum = add[31:0];

    // One right shifter; left shifts reverse the bits before and after.
    wire        left = op[2:0] == 3'b001;
    wire [31:0] rev_a, rev_s, s0, s1, s2, s3, s4, s5;
    wire        fill = op[3] && a[31];
    genvar i;
    generate for (i = 0; i < 32; i = i + 1) begin : rev
        assign rev_a[i] = a[31-i];
        assign rev_s[i] = s5[31-i];
    end endgenerate
    assign s0 = left ? rev_a : a;
    assign s1 = b[0] ? {fill, s0[31:1]}        : s0;
    assign s2 = b[1] ? {{2{fill}}, s1[31:2]}   : s1;
    assign s3 = b[2] ? {{4{fill}}, s2[31:4]}   : s2;
    assign s4 = b[3] ? {{8{fill}}, s3[31:8]}   : s3;
    assign s5 = b[4] ? {{16{fill}}, s4[31:16]} : s4;

    always @* case (op[2:0])
        3'b000: y = add[31:0];
        3'b001: y = rev_s;
        3'b010: y = {31'd0, lt};
        3'b011: y = {31'd0, ltu};
        3'b100: y = a ^ b;
        3'b101: y = s5;
        3'b110: y = a | b;
        default: y = a & b;
    endcase
endmodule
