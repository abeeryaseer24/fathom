// Shares the two memory chips. One processor clock (80 ns) is three turns of 26.7 ns:
//   turn 2: read the next instruction    turn 0: read or write data    turn 1: read four dots for the screen
// A write needs two turns, so the screen waits that time. The order is the same as in rtl/soc.v:
// the instruction is read before the store of the same clock.
//
// "fast" makes "clk", so clk always rises a little after fast. That gives two rules, kept below:
// - fast listens to signals made by clk only at the end of turns 1 and 2, when they had 53 ns or more to settle
// - signals made by fast for clk change only at the end of turns 0 and 1, never while clk rises
module memory (
    input  wire        fast,                 // 37.5 MHz
    output reg         clk,                  // 12.5 MHz, for everything else
    output reg  [1:0]  turn,
    // processor, in clk
    input  wire [17:0] iaddr,
    output reg  [31:0] iword,
    input  wire [17:0] daddr,
    input  wire        dwrite,
    input  wire [3:0]  dmask,
    input  wire [31:0] dwdata,
    output reg  [31:0] dword,
    // screen, in clk: flip sask to ask, the word is there when sdone equals sask
    input  wire        sask,
    input  wire [17:0] saddr,
    output reg         sdone,
    output reg  [31:0] sword,
    // the next value of every memory leg. The registers themselves sit in the legs, see console.v
    output reg  [17:0] a,
    output wire [31:0] d_out,
    output wire        d_drive,
    output reg         oe_n,
    output wire        we_n,
    output reg  [3:0]  be_n,
    input  wire [31:0] d_in                  // the data legs, caught at the last fast edge
);
    reg [17:0] a_now, s_a;
    reg [31:0] w, s_word;
    reg [3:0]  be_now;
    reg        writing, s_go, s_tag, s_served, s_sent, s_got;
    wire       s_send = turn == 2'd0 && !writing && s_go;

    always @(*) begin
        a = a_now; be_n = be_now; oe_n = 1'b1;
        case (turn)
            2'd1: begin a = iaddr; oe_n = 1'b0; be_n = 4'd0; end
            2'd2: begin a = daddr; oe_n = dwrite; be_n = dwrite ? ~dmask : 4'd0; end
            default: if (!writing) begin a = s_a; oe_n = 1'b0; end
        endcase
    end
    // Address first, then the write pulse half a turn later. Data is driven once the chips have let go of the wires.
    assign we_n    = !(turn == 2'd0 && writing);
    assign d_drive = turn == 2'd0 && writing;
    assign d_out   = w;

    always @(posedge fast) begin
        turn   <= turn == 2'd2 ? 2'd0 : turn + 2'd1;
        clk    <= turn == 2'd2;
        a_now  <= a;
        be_now <= be_n;
        case (turn)
            2'd0: begin
                iword  <= d_in;
                s_sent <= s_send;
                if (s_send) s_served <= s_tag;
                if (s_got) begin sword <= s_word; sdone <= s_served; end
            end
            2'd1: begin
                dword <= d_in;
                s_a   <= saddr;
                s_tag <= sask;
                s_go  <= sask != s_served;
            end
            default: begin
                writing <= dwrite;
                w       <= dwdata;
                s_word  <= d_in;
                s_got   <= s_sent;
            end
        endcase
    end
    initial begin turn = 0; clk = 0; writing = 0; s_go = 0; s_tag = 0; s_served = 0; s_sent = 0; s_got = 0; sdone = 0; a_now = 0; be_now = 0; w = 0; s_a = 0; end
endmodule
