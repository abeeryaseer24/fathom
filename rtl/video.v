// 640 x 480 VGA from two 320 x 240 pages of 8-bit pixels and a palette. Each pixel is shown as a 2 x 2 block.
module video (
    input  wire        clk,                 // processor clock, 12.5 MHz
    input  wire        en,
    input  wire        page,                // which page the processor is touching
    input  wire [14:0] addr,                // word in that page
    input  wire        pal,                 // touching the palette instead
    input  wire [3:0]  wstrb,
    input  wire [31:0] wdata,
    output reg  [31:0] rdata,
    input  wire        pix,                 // pixel clock, 25 MHz
    input  wire        rst,
    input  wire        shown,               // which page is on the screen
    output reg         hsync, vsync, active,
    output wire [23:0] rgb
);
    localparam WORDS = 19200;
    reg [31:0] fb [0:2*WORDS-1];
    reg [23:0] palette [0:255];
    wire        on_page = addr < WORDS;
    wire [15:0] at = {1'b0, addr} + (page ? 16'd19200 : 16'd0);
    reg [31:0] fb_q;
    reg [23:0] pal_q;
    reg        was_pal, was_in;
    always @(posedge clk) if (en) begin
        if (!pal && on_page) begin
            if (wstrb[0]) fb[at][7:0]   <= wdata[7:0];
            if (wstrb[1]) fb[at][15:8]  <= wdata[15:8];
            if (wstrb[2]) fb[at][23:16] <= wdata[23:16];
            if (wstrb[3]) fb[at][31:24] <= wdata[31:24];
        end
        fb_q <= fb[at];
        was_pal <= pal; was_in <= on_page;
    end
    always @(posedge clk) if (en) begin
        if (pal && addr < 256) begin
            if (wstrb[0]) palette[addr[7:0]][7:0]   <= wdata[7:0];
            if (wstrb[1]) palette[addr[7:0]][15:8]  <= wdata[15:8];
            if (wstrb[2]) palette[addr[7:0]][23:16] <= wdata[23:16];
        end
        pal_q <= palette[addr[7:0]];
    end
    always @(*) rdata = was_pal ? {8'd0, pal_q} : was_in ? fb_q : 32'd0;

    // The beam starts in the blank lines, so the first frame tick comes exactly one frame later.
    reg [9:0] x, y;
    always @(posedge pix) begin
        if (rst) begin x <= 10'd0; y <= 10'd480; end
        else if (x == 10'd799) begin x <= 10'd0; y <= y == 10'd524 ? 10'd0 : y + 10'd1; end
        else x <= x + 10'd1;
    end
    wire [15:0] row = {7'd0, y[8:1], 1'b0};                    // 2 * line
    wire [15:0] scan = (row << 5) + (row << 3) + {8'd0, x[9:3] + 1'b0} + (shown ? 16'd19200 : 16'd0); // 80 words a line
    // Three steps: pixel word, palette entry, colour. The sync signals wait the same time.
    reg [31:0] word;
    reg [1:0]  lane;
    reg [23:0] colour;
    reg        act1, hs1, vs1;
    wire [7:0] index = word[8 * lane +: 8];
    always @(posedge pix) begin
        word <= fb[scan < 2 * WORDS ? scan : 16'd0];
        lane <= x[2:1];
        act1 <= x < 10'd640 && y < 10'd480;
        hs1  <= !(x >= 10'd656 && x < 10'd752);
        vs1  <= !(y >= 10'd490 && y < 10'd492);
        colour <= palette[index];
        active <= act1; hsync <= hs1; vsync <= vs1;
    end
    assign rgb = active ? colour : 24'd0;
    initial begin x = 0; y = 480; rdata = 0; was_pal = 0; was_in = 0; end
endmodule
