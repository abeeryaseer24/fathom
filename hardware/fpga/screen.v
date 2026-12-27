// Drives the ILI9341 screen over eight data wires, one byte in each processor clock.
// First the start-up commands, then one whole picture after every frame tick: 153,600 bytes in 210,000 clocks.
module screen #(parameter TURN = 8'h28) (    // how the picture is turned: 28 or E8 for wide, the other way up
    input  wire        clk, rst,
    input  wire        start, page,          // send this page now
    // palette, written by the processor
    input  wire        pal_write,
    input  wire [2:0]  pal_mask,
    input  wire [7:0]  pal_addr,
    input  wire [23:0] pal_data,
    // memory
    output reg         ask,
    output reg  [17:0] addr,
    input  wire        answer,
    input  wire [31:0] word,
    // to the screen
    output reg         go, dc,
    output reg  [7:0]  data,
    output reg         rst_n, light,
    output wire        ready
);
    // Two marks and a byte. 0 = command, 1 = data for it, 2 = wait (times 5.2 ms), 3 = end of the list.
    // Values as in Adafruit's ILI9341 library (BSD licence), checked against the chip's datasheet.
    reg [9:0] list [0:255];
    reg [9:0] item;
    reg [7:0] at;
    integer i;
    task c; input [7:0] x; begin list[i] = {2'd0, x}; i = i + 1; end endtask
    task d; input [7:0] x; begin list[i] = {2'd1, x}; i = i + 1; end endtask
    task w; input [7:0] x; begin list[i] = {2'd2, x}; i = i + 1; end endtask
    task d4; input [31:0] x; begin d(x[31:24]); d(x[23:16]); d(x[15:8]); d(x[7:0]); end endtask
    localparam PICTURE = 8'd128;
    initial begin
        for (i = 0; i < 256; i = i + 1) list[i] = {2'd3, 8'd0};
        i = 0;
        w(24);                                                     // 126 ms after reset, the chip wants 120
        c(8'hef); d(8'h03); d(8'h80); d(8'h02);
        c(8'hcf); d(8'h00); d(8'hc1); d(8'h30);
        c(8'hed); d4(32'h64031281);
        c(8'he8); d(8'h85); d(8'h00); d(8'h78);
        c(8'hcb); d4(32'h392c0034); d(8'h02);
        c(8'hf7); d(8'h20);
        c(8'hea); d(8'h00); d(8'h00);
        c(8'hc0); d(8'h23);                                        // supply levels
        c(8'hc1); d(8'h10);
        c(8'hc5); d(8'h3e); d(8'h28);
        c(8'hc7); d(8'h86);
        c(8'h36); d(TURN);
        c(8'h3a); d(8'h55);                                        // 16 bits for each dot
        c(8'hb1); d(8'h00); d(8'h18);                              // the glass refreshes 79 times a second
        c(8'hb6); d(8'h08); d(8'h82); d(8'h27);
        c(8'hf2); d(8'h00);
        c(8'h26); d(8'h01);
        c(8'he0); d4(32'h0f312b0c); d4(32'h0e084ef1); d4(32'h37071003); d(8'h0e); d(8'h09); d(8'h00);
        c(8'he1); d4(32'h000e1403); d4(32'h110731c1); d4(32'h48080f0c); d(8'h31); d(8'h36); d(8'h0f);
        c(8'h11); w(24);                                           // wake up, then wait again
        c(8'h29);                                                  // show
        i = 128;                                                   // PICTURE
        c(8'h2a); d4(32'h0000013f);                                // columns 0 to 319
        c(8'h2b); d4(32'h000000ef);                                // lines 0 to 239
        c(8'h2c);                                                  // dots follow
    end

    localparam RESET = 2'd0, LIST = 2'd1, IDLE = 2'd2, DOTS = 2'd3;
    reg [1:0]  state;
    reg [15:0] tick;
    reg [7:0]  left;
    reg        fresh, waiting, first, late;
    assign ready = state == IDLE;

    // Dots: a word waits in "next", moves to "four", and each dot becomes a colour in "colour".
    reg [15:0] palette [0:255];
    reg [15:0] colour;
    reg [31:0] next, four;
    reg [14:0] words;
    reg [1:0]  lane;
    reg        next_ok, four_ok, dot_ok, low, asked, shown;
    wire       step = !dot_ok || low;                              // the colour is used up in this clock
    wire       take = step && four_ok;
    wire       move = next_ok && (!four_ok || (take && lane == 2'd3));
    wire [7:0] dot  = four[8 * lane +: 8];
    wire [15:0] rgb = {pal_data[23:19], pal_data[15:10], pal_data[7:3]};
    wire [15:0] keep = {{5{pal_mask[2]}}, {6{pal_mask[1]}}, {5{pal_mask[0]}}};
    genvar g;
    generate for (g = 0; g < 16; g = g + 1) begin : bits
        always @(posedge clk) if (pal_write && keep[g]) palette[pal_addr][g] <= rgb[g];
    end endgenerate
    always @(posedge clk) if (take) colour <= palette[dot];
    always @(posedge clk) item <= list[at];

    always @(posedge clk) begin
        go <= 1'b0;
        tick <= tick + 16'd1;
        if (start) late <= 1'b1;
        if (rst) begin
            state <= RESET; tick <= 16'd0; rst_n <= 1'b0; light <= 1'b0; late <= 1'b0; first <= 1'b1;
            at <= 8'd0; fresh <= 1'b0; waiting <= 1'b0; ask <= 1'b0; asked <= 1'b0;
        end else case (state)
            RESET: if (&tick) begin rst_n <= 1'b1; state <= LIST; at <= 8'd0; fresh <= 1'b0; end
            LIST: if (waiting) begin
                if (&tick) begin left <= left - 8'd1; if (left == 8'd0) waiting <= 1'b0; end
            end else if (!fresh) fresh <= 1'b1;                    // the list needs one clock to answer
            else begin
                at <= at + 8'd1; fresh <= 1'b0;
                case (item[9:8])
                    2'd2: begin waiting <= 1'b1; left <= item[7:0]; end
                    2'd3: begin
                        state <= first ? IDLE : DOTS; first <= 1'b0;
                        words <= 15'd0; lane <= 2'd0; next_ok <= 1'b0; four_ok <= 1'b0; dot_ok <= 1'b0; low <= 1'b0; asked <= 1'b0;
                    end
                    default: begin go <= 1'b1; dc <= item[8]; data <= item[7:0]; end
                endcase
            end
            IDLE: if (late) begin late <= start; shown <= page; at <= PICTURE; fresh <= 1'b0; state <= LIST; end
            DOTS: begin
                dc <= 1'b1;
                if (dot_ok) begin go <= 1'b1; data <= low ? colour[7:0] : colour[15:8]; low <= !low; end
                if (step) dot_ok <= take;
                if (take) begin lane <= lane + 2'd1; if (lane == 2'd3) four_ok <= 1'b0; end
                if (move) begin four <= next; four_ok <= 1'b1; next_ok <= 1'b0; end
                if (asked && ask == answer) begin next <= word; next_ok <= 1'b1; asked <= 1'b0; end
                if (!asked && !next_ok && words != 15'd19200) begin
                    ask <= !ask; asked <= 1'b1; addr <= {2'b01, shown, words}; words <= words + 15'd1;
                end
                if (words == 15'd19200 && !asked && !next_ok && !four_ok && !dot_ok) begin state <= IDLE; light <= 1'b1; end
            end
        endcase
    end
    initial begin
        state = RESET; tick = 0; left = 0; fresh = 0; waiting = 0; first = 1; late = 0; at = 0; ask = 0; addr = 0; go = 0; dc = 0; data = 0; rst_n = 0; light = 0;
        next_ok = 0; four_ok = 0; dot_ok = 0; low = 0; asked = 0; shown = 0; words = 0; lane = 0; next = 0; four = 0;
    end
endmodule
