// Picks the byte or half word out of the memory word and extends its sign.
module load_align (
    input  wire [1:0]  addr,
    input  wire [2:0]  funct3,
    input  wire        is_load,
    input  wire [31:0] word, result,
    output wire [31:0] out
);
    wire [15:0] half = addr[1] ? word[31:16] : word[15:0];
    wire [7:0]  byte_ = addr[0] ? half[15:8] : half[7:0];
    wire        sign = !funct3[2];
    wire [31:0] data = funct3[1:0] == 2'd0 ? {{24{sign && byte_[7]}}, byte_} :
                       funct3[1:0] == 2'd1 ? {{16{sign && half[15]}}, half} : word;
    assign out = is_load ? data : result;
endmodule
