// The whole computer for the console board: Plumb, the two memory chips, the screen, sound, buttons and the flash chip.
// It gives Plumb the same memory, at the same clock, as rtl/soc.v does, so programs run the same, clock for clock.
module computer (
    input  wire        fast,                 // 37.5 MHz
    input  wire        ok,                   // that clock is steady
    output wire [17:0] mem_a,
    output wire [31:0] mem_d_out,
    output wire        mem_d_drive, mem_oe_n, mem_we_n,
    output wire [3:0]  mem_be_n,
    input  wire [31:0] mem_d_in,
    output wire        flash_cs_n, flash_sck, flash_mosi,
    input  wire        flash_miso,
    output reg  [7:0]  lcd_d,
    output reg         lcd_wr_n, lcd_dc,
    output wire        lcd_rst_n, lcd_light,
    input  wire [6:0]  buttons_n,            // start B A down up right left, 0 while pressed
    output wire        audio_pwm, audio_on,
    output wire        led
);
    wire clk;
    wire [1:0] turn;
    reg [3:0] waking;
    reg [1:0] steady;
    always @(posedge clk) begin
        steady <= {steady[0], ok};
        waking <= !steady[1] ? 4'd0 : waking == 4'd15 ? 4'd15 : waking + 4'd1;
    end
    wire rst = waking != 4'd15;

    // ---- start: load the program and wake the screen, then release Plumb
    wire        l_write, loaded, bad, awake;
    wire [17:0] l_addr;
    wire [31:0] l_data;
    loader u_loader (.clk(clk), .rst(rst), .cs_n(flash_cs_n), .sck(flash_sck), .mosi(flash_mosi), .miso(flash_miso),
        .write(l_write), .addr(l_addr), .data(l_data), .done(loaded), .bad(bad));
    reg run;
    always @(posedge clk) if (rst) run <= 1'b0; else if (loaded && awake) run <= 1'b1;
    wire cpu_rst = !run;
    reg [22:0] blink;
    always @(posedge clk) blink <= blink + 23'd1;
    assign led = run || (bad && blink[22]);  // steady: running. Blinking: no good program in the flash chip.

    // ---- Plumb
    wire [31:0] imem_addr, dmem_addr, dmem_wdata, iword, dword;
    wire [3:0]  dmem_wstrb;
    wire        dmem_en, video_page;
    reg         i_ok;
    reg [1:0]   from;
    reg [23:0]  pal_q;
    reg [6:0]   held;
    wire in_ram   = dmem_addr[31:17] == 15'd0;
    wire in_video = dmem_addr[31:19] == 13'h0200;
    wire in_page  = in_video && !dmem_addr[18] && dmem_addr[16:2] < 15'd19200;
    wire in_pal   = in_video && dmem_addr[18] && dmem_addr[16:10] == 7'd0;
    wire in_io    = dmem_addr[31:28] == 4'd2;
    always @(posedge clk) begin
        i_ok <= imem_addr[31:17] == 15'd0;
        if (dmem_en) from <= in_ram || in_page ? 2'd0 : in_video && dmem_addr[18] ? 2'd1 : 2'd2;
    end
    wire [31:0] dmem_rdata = from == 2'd0 ? dword : from == 2'd1 ? {8'd0, pal_q} : 32'd0;

    // One picture every 210,000 clocks, as on the VGA version.
    reg [17:0] ticks;
    reg        shown, start;
    wire       frame_tick = ticks == 18'd209999;
    always @(posedge clk) begin
        start <= 1'b0;
        if (cpu_rst) begin ticks <= 18'd1; shown <= 1'b0; end
        else begin
            ticks <= frame_tick ? 18'd0 : ticks + 18'd1;
            start <= frame_tick;
            if (frame_tick) shown <= video_page;
        end
    end

    plumb u_plumb (.clk(clk), .rst(cpu_rst), .imem_addr(imem_addr), .imem_rdata(i_ok ? iword : 32'd0),
        .dmem_en(dmem_en), .dmem_addr(dmem_addr), .dmem_wdata(dmem_wdata), .dmem_wstrb(dmem_wstrb), .dmem_rdata(dmem_rdata),
        .buttons({9'd0, held}), .key_strobe(1'b0), .key_code(8'd0), .frame_tick(frame_tick && run), .video_page(video_page),
        /* verilator lint_off PINCONNECTEMPTY */
        .wb_valid(), .wb_wen(), .wb_pc(), .wb_rd(), .wb_data());
        /* verilator lint_on PINCONNECTEMPTY */

    // ---- memory: the program from 0, the two pages from 0x40000 and 0x60000
    wire        s_ask, s_done;
    wire [17:0] s_addr;
    wire [31:0] s_word;
    wire [17:0] d_addr = !run ? l_addr : in_ram ? {3'd0, dmem_addr[16:2]} : {2'b01, dmem_addr[17:2]};
    wire        d_write = !run ? l_write : dmem_en && dmem_wstrb != 4'd0 && (in_ram || in_page);
    memory u_memory (.fast(fast), .clk(clk), .turn(turn), .iaddr({3'd0, imem_addr[16:2]}), .iword(iword),
        .daddr(d_addr), .dwrite(d_write), .dmask(run ? dmem_wstrb : 4'd15), .dwdata(run ? dmem_wdata : l_data), .dword(dword),
        .sask(s_ask), .saddr(s_addr), .sdone(s_done), .sword(s_word),
        .a(mem_a), .d_out(mem_d_out), .d_drive(mem_d_drive), .oe_n(mem_oe_n), .we_n(mem_we_n), .be_n(mem_be_n), .d_in(mem_d_in));

    // ---- palette: this copy answers the processor, the one in screen.v feeds the screen
    wire pal_write = run && dmem_en && in_pal && dmem_wstrb != 4'd0;
    reg [7:0] pal_r [0:255], pal_g [0:255], pal_b [0:255];
    always @(posedge clk) if (dmem_en) begin
        if (pal_write && dmem_wstrb[0]) pal_b[dmem_addr[9:2]] <= dmem_wdata[7:0];
        if (pal_write && dmem_wstrb[1]) pal_g[dmem_addr[9:2]] <= dmem_wdata[15:8];
        if (pal_write && dmem_wstrb[2]) pal_r[dmem_addr[9:2]] <= dmem_wdata[23:16];
        pal_q <= {pal_r[dmem_addr[9:2]], pal_g[dmem_addr[9:2]], pal_b[dmem_addr[9:2]]};
    end

    // ---- screen: a byte leaves in turn 2, and the write wire rises two turns later while the byte stays
    wire       go, dc;
    wire [7:0] byte_;
    screen u_screen (.clk(clk), .rst(rst), .start(start), .page(shown),
        .pal_write(pal_write), .pal_mask(dmem_wstrb[2:0]), .pal_addr(dmem_addr[9:2]), .pal_data(dmem_wdata[23:0]),
        .ask(s_ask), .addr(s_addr), .answer(s_done), .word(s_word),
        .go(go), .dc(dc), .data(byte_), .rst_n(lcd_rst_n), .light(lcd_light), .ready(awake));
    always @(posedge fast) begin
        if (turn == 2'd1) begin lcd_d <= byte_; lcd_dc <= dc; lcd_wr_n <= !go; end
        if (turn == 2'd0) lcd_wr_n <= 1'b1;
    end

    sound u_sound (.clk(clk), .rst(cpu_rst), .write(dmem_en && in_io && dmem_addr[4:2] == 3'd5 && dmem_wstrb == 4'd15), .value(dmem_wdata[23:0]),
        .fast(fast), .sync(turn == 2'd1), .pwm(audio_pwm), .on(audio_on));

    // ---- buttons: looked at every 5.2 ms, longer than their contacts bounce
    reg [6:0]  b0, b1;
    reg [15:0] rest;
    always @(posedge clk) begin
        b0 <= ~buttons_n; b1 <= b0; rest <= rest + 16'd1;
        if (&rest) held <= b1;
    end
    initial begin waking = 0; steady = 0; run = 0; blink = 0; i_ok = 0; from = 0; held = 0; ticks = 1; shown = 0; start = 0; lcd_d = 0; lcd_wr_n = 1; lcd_dc = 0; b0 = 0; b1 = 0; rest = 0; end
endmodule
