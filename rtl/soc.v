// The whole computer for a board: Plumb, 128 KB of memory, a VGA screen and a PS/2 keyboard.
module soc #(parameter PROGRAM = "") (
    input  wire        clk25,
    input  wire        rst_n,
    input  wire        ps2_clk, ps2_data,
    output wire        hsync, vsync, active,
    output wire [23:0] rgb,
    output reg         done                 // the program asked to stop
);
    // The processor runs at half the pixel clock.
    reg half;
    wire clk = half;
    always @(posedge clk25) half <= !half;
    reg [1:0] rs;
    always @(posedge clk) rs <= {rs[0], !rst_n};
    wire rst = rs[1];

    wire [31:0] imem_addr, dmem_addr, dmem_wdata;
    wire [3:0]  dmem_wstrb;
    wire        dmem_en, video_page, key_strobe;
    wire [15:0] buttons;
    wire [7:0]  key_code;
    reg  [31:0] imem_rdata, ram_q;
    wire [31:0] video_q;
    reg  [1:0]  from;

    reg [31:0] ram [0:32767];
    initial if (PROGRAM != "") $readmemh(PROGRAM, ram);
    wire in_ram = dmem_addr[31:17] == 15'd0;
    wire [14:0] da = dmem_addr[16:2];
    always @(posedge clk) imem_rdata <= imem_addr[31:17] == 15'd0 ? ram[imem_addr[16:2]] : 32'd0;
    always @(posedge clk) if (dmem_en) begin
        if (in_ram) begin
            if (dmem_wstrb[0]) ram[da][7:0]   <= dmem_wdata[7:0];
            if (dmem_wstrb[1]) ram[da][15:8]  <= dmem_wdata[15:8];
            if (dmem_wstrb[2]) ram[da][23:16] <= dmem_wdata[23:16];
            if (dmem_wstrb[3]) ram[da][31:24] <= dmem_wdata[31:24];
        end
        ram_q <= ram[da];
        from <= in_ram ? 2'd0 : dmem_addr[31:28] == 4'd1 ? 2'd1 : 2'd2;
    end
    wire [31:0] dmem_rdata = from == 2'd0 ? ram_q : from == 2'd1 ? video_q : 32'd0;

    // One frame is 800 x 525 pixels at 25 MHz, which is 210,000 processor clocks.
    reg [17:0] ticks;
    wire frame_tick = ticks == 18'd209999;
    reg shown;
    always @(posedge clk) begin
        if (rst) begin ticks <= 18'd1; shown <= 1'b0; done <= 1'b0; end
        else begin
            ticks <= frame_tick ? 18'd0 : ticks + 18'd1;
            if (frame_tick) shown <= video_page;
            if (dmem_en && dmem_addr[31:28] == 4'd2 && dmem_addr[4:2] == 3'd7 && dmem_wstrb != 4'd0) done <= 1'b1;
        end
    end

    plumb u_plumb (.clk(clk), .rst(rst), .imem_addr(imem_addr), .imem_rdata(imem_rdata),
        .dmem_en(dmem_en), .dmem_addr(dmem_addr), .dmem_wdata(dmem_wdata), .dmem_wstrb(dmem_wstrb), .dmem_rdata(dmem_rdata),
        .buttons(buttons), .key_strobe(key_strobe), .key_code(key_code), .frame_tick(frame_tick && !rst), .video_page(video_page),
        /* verilator lint_off PINCONNECTEMPTY */
        .wb_valid(), .wb_wen(), .wb_pc(), .wb_rd(), .wb_data());
        /* verilator lint_on PINCONNECTEMPTY */
    ps2 u_ps2 (.clk(clk), .rst(rst), .ps2_clk(ps2_clk), .ps2_data(ps2_data), .buttons(buttons), .key_strobe(key_strobe), .key_code(key_code));
    video u_video (.clk(clk), .en(dmem_en && dmem_addr[31:28] == 4'd1 && dmem_addr[27:19] == 9'd0), .page(dmem_addr[17]), .addr(dmem_addr[16:2]), .pal(dmem_addr[18]),
        .wstrb(dmem_wstrb), .wdata(dmem_wdata), .rdata(video_q), .pix(clk25), .rst(rst), .shown(shown),
        .hsync(hsync), .vsync(vsync), .active(active), .rgb(rgb));
    initial begin half = 0; rs = 3; from = 0; ticks = 0; shown = 0; done = 0; imem_rdata = 0; ram_q = 0; end
endmodule
