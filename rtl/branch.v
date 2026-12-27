// Branch unit: decides whether to jump, and works out where to.
module branch (
    input  wire [31:0] pc, a, b, imm,
    input  wire [2:0]  funct3,
    input  wire        is_branch, is_jal, is_jalr,
    output wire        taken,
    output wire [31:0] target
);
    wire        eq   = a == b;
    wire [32:0] diff = {1'b0, a} - {1'b0, b};
    wire        ltu  = diff[32];
    wire        lt   = (a[31] ^ b[31]) ? a[31] : ltu;
    wire        cond = (funct3[2] ? (funct3[1] ? ltu : lt) : eq) ^ funct3[0];
    wire [31:0] raw  = (is_jalr ? a : pc) + imm;
    assign target = {raw[31:1], raw[0] && !is_jalr};
    assign taken  = (is_branch && cond) || is_jal || is_jalr;
endmodule
