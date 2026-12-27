// After power-on: copies the program from the flash chip into memory, clears both screen pages, then lets Plumb start.
// In flash, at 256 KB: the word "FATH", the sum of all program words, then 128 KB of program.
module loader (
    input  wire        clk, rst,
    output reg         cs_n, sck,
    output wire        mosi,
    input  wire        miso,
    output reg         write,
    output reg  [17:0] addr,
    output reg  [31:0] data,
    output wire        done, bad
);
    localparam START = 3'd0, WAKE = 3'd1, GAP = 3'd2, ASK = 3'd3, READ = 3'd4, CLEAR = 3'd5, DONE = 3'd6, BAD = 3'd7;
    reg [2:0]  state;
    reg [10:0] pause;
    reg [31:0] out, in;
    reg [4:0]  bits;                // how many are left in this word
    reg [15:0] words;
    reg [31:0] sum, want;
    reg        magic;
    wire [31:0] shifted = {in[30:0], miso};
    wire [31:0] word = {shifted[7:0], shifted[15:8], shifted[23:16], shifted[31:24]};
    assign mosi = out[31];
    assign done = state == DONE;
    assign bad  = state == BAD;

    always @(posedge clk) begin
        write <= 1'b0;
        if (rst) begin state <= START; pause <= 11'd0; cs_n <= 1'b1; sck <= 1'b0; end
        else case (state)
            START, GAP: begin                       // 164 us: the flash wants 20 us after power-on, 3 us after waking
                pause <= pause + 11'd1;
                if (&pause) begin
                    state <= state == START ? WAKE : ASK;
                    out   <= state == START ? 32'hab000000 : 32'h03040000;  // wake up; read from 0x040000
                    bits  <= state == START ? 5'd7 : 5'd31;
                    cs_n  <= 1'b0;
                end
            end
            WAKE, ASK, READ: begin                  // one bit takes two clocks: 6.25 MHz, the flash allows 50
                sck <= !sck;
                if (!sck) in <= shifted;
                else begin
                    out  <= out << 1;
                    bits <= bits - 5'd1;
                    if (bits == 5'd0 && state == WAKE) begin state <= GAP; cs_n <= 1'b1; end
                    if (bits == 5'd0 && state == ASK) begin state <= READ; words <= 16'd0; sum <= 32'd0; end
                end
                if (!sck && bits == 5'd0 && state == READ) begin
                    words <= words + 16'd1;
                    if (words == 16'd0) magic <= word == 32'h48544146;
                    else if (words == 16'd1) want <= word;
                    else begin
                        write <= 1'b1; data <= word; addr <= {2'd0, words - 16'd2};
                        sum <= sum + word;
                    end
                end
                if (sck && words == 16'd32770) begin state <= CLEAR; cs_n <= 1'b1; words <= 16'd0; end
            end
            CLEAR: begin
                write <= 1'b1; data <= 32'd0; addr <= {2'b01, words};
                words <= words + 16'd1;
                if (&words) state <= magic && sum == want ? DONE : BAD;
            end
            default: ;
        endcase
    end
    initial begin state = START; pause = 0; cs_n = 1; sck = 0; write = 0; addr = 0; data = 0; out = 0; in = 0; bits = 0; words = 0; sum = 0; want = 0; magic = 0; end
endmodule
