// Pipeline register between Fetch and Decode.
module if_id (
    input  wire        clk, rst, stall, flush,
    input  wire [31:0] pc, instr,
    output reg         id_valid,
    output reg  [31:0] id_pc, id_instr
);
    always @(posedge clk) begin
        if (rst || flush) id_valid <= 1'b0;
        else if (!stall)  id_valid <= 1'b1;
        if (!stall) begin
            id_pc    <= pc;
            id_instr <= instr;
        end
    end
    initial begin id_valid = 0; id_pc = 0; id_instr = 0; end
endmodule
