// Control and status registers, traps and interrupts (machine mode only).
module csr (
    input  wire        clk, rst,
    input  wire        en,             // a real CSR instruction is in Execute
    input  wire [11:0] addr,
    input  wire [2:0]  funct3,
    input  wire [4:0]  rs1_field,
    input  wire [31:0] rs1_val,
    output reg  [31:0] rdata,
    output wire        bad,            // no such register, or read-only
    input  wire        trap, mret, commit,
    input  wire [4:0]  cause,          // {interrupt, code}
    input  wire [31:0] epc, tval,
    input  wire        irq_timer, irq_key,
    output wire        take_timer, take_key,
    output reg  [31:0] mtvec, mepc
);
    reg        mie, mpie, mtie, meie;
    reg [31:0] mscratch, mtval;
    reg [4:0]  mcause;
    reg        known;

    always @* begin
        known = 1'b1;
        case (addr)
            12'h300: rdata = {19'd0, 2'b11, 3'd0, mpie, 3'd0, mie, 3'd0};
            12'h301: rdata = 32'h40000100;
            12'h304: rdata = {20'd0, meie, 3'd0, mtie, 7'd0};
            12'h305: rdata = mtvec;
            12'h340: rdata = mscratch;
            12'h341: rdata = mepc;
            12'h342: rdata = {mcause[4], 27'd0, mcause[3:0]};
            12'h343: rdata = mtval;
            12'h344: rdata = {20'd0, irq_key, 3'd0, irq_timer, 7'd0};
            12'hF11, 12'hF12, 12'hF13, 12'hF14: rdata = 32'd0;
            default: begin rdata = 32'd0; known = 1'b0; end
        endcase
    end

    wire [31:0] src    = funct3[2] ? {27'd0, rs1_field} : rs1_val;
    wire        writes = funct3[1:0] == 2'b01 || rs1_field != 5'd0;
    wire [31:0] wdata  = funct3[1:0] == 2'b01 ? src :
                         funct3[1:0] == 2'b10 ? (rdata | src) : (rdata & ~src);
    assign bad = en && (!known || (writes && addr[11:10] == 2'b11));
    wire   we  = en && commit && writes;

    assign take_key   = mie && meie && irq_key;
    assign take_timer = mie && mtie && irq_timer && !take_key;

    always @(posedge clk) begin
        if (rst) begin
            mie <= 1'b0; mpie <= 1'b0; mtie <= 1'b0; meie <= 1'b0;
            mtvec <= 32'd0; mscratch <= 32'd0; mepc <= 32'd0; mcause <= 5'd0; mtval <= 32'd0;
        end else if (trap) begin
            mepc <= epc; mcause <= cause; mtval <= tval; mpie <= mie; mie <= 1'b0;
        end else if (mret) begin
            mie <= mpie; mpie <= 1'b1;
        end else if (we) case (addr)
            12'h300: begin mie <= wdata[3]; mpie <= wdata[7]; end
            12'h304: begin mtie <= wdata[7]; meie <= wdata[11]; end
            12'h305: mtvec    <= {wdata[31:2], 2'b00};
            12'h340: mscratch <= wdata;
            12'h341: mepc     <= {wdata[31:2], 2'b00};
            12'h342: mcause   <= {wdata[31], wdata[3:0]};
            12'h343: mtval    <= wdata;
            default: ;
        endcase
    end
    initial begin
        mie = 0; mpie = 0; mtie = 0; meie = 0; mtvec = 0; mscratch = 0; mepc = 0; mcause = 0; mtval = 0;
    end
endmodule
