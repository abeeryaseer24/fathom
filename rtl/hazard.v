// A load's data arrives one stage too late to forward to the very next
// instruction, so that instruction waits in Decode for one cycle.
module hazard (
    input  wire       id_valid,
    input  wire [4:0] rs1, rs2,
    input  wire       use_rs1, use_rs2,
    input  wire       ex_valid, ex_is_load,
    input  wire [4:0] ex_rd,
    output wire       stall
);
    assign stall = id_valid && ex_valid && ex_is_load && ex_rd != 5'd0 &&
                   ((use_rs1 && rs1 == ex_rd) || (use_rs2 && rs2 == ex_rd));
endmodule
