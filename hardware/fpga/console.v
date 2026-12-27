// The outside of the chip: which leg does what. The legs' numbers are in ../console.pcf.
module console (
    input  wire        CLK_25M,
    output wire [17:0] MEM_A,
    inout  wire [31:0] MEM_D,
    output wire        MEM_CE_N, MEM_OE_N, MEM_WE_N,
    output wire [3:0]  MEM_BE_N,
    output wire        FLASH_CS_N, FLASH_SCK, FLASH_MOSI,
    input  wire        FLASH_MISO,
    output wire [7:0]  LCD_D,
    output wire        LCD_WR_N, LCD_RD_N, LCD_DC, LCD_CS_N, LCD_RST_N, LCD_BACKLIGHT,
    input  wire        BTN_LEFT, BTN_RIGHT, BTN_UP, BTN_DOWN, BTN_A, BTN_B, BTN_START,
    output wire        AUDIO_PWM, AUDIO_ON, LED_RUN, UART_TX,
    input  wire        UART_RX
);
    // 25 MHz x 24 / 16 = 37.5 MHz
    wire fast, lock;
    SB_PLL40_PAD #(.FEEDBACK_PATH("SIMPLE"), .DIVR(4'd0), .DIVF(7'd23), .DIVQ(3'd4), .FILTER_RANGE(3'd2))
        pll (.PACKAGEPIN(CLK_25M), .PLLOUTGLOBAL(fast), .LOCK(lock), .RESETB(1'b1), .BYPASS(1'b0));

    wire [17:0] a;
    wire [31:0] d_out, d_in;
    wire        drive, oe_n, we_n;
    wire [3:0]  be_n;
    computer u_computer (.fast(fast), .ok(lock), .mem_a(a), .mem_d_out(d_out), .mem_d_drive(drive), .mem_oe_n(oe_n), .mem_we_n(we_n), .mem_be_n(be_n), .mem_d_in(d_in),
        .flash_cs_n(FLASH_CS_N), .flash_sck(FLASH_SCK), .flash_mosi(FLASH_MOSI), .flash_miso(FLASH_MISO),
        .lcd_d(LCD_D), .lcd_wr_n(LCD_WR_N), .lcd_dc(LCD_DC), .lcd_rst_n(LCD_RST_N), .lcd_light(LCD_BACKLIGHT),
        .buttons_n({BTN_START, BTN_B, BTN_A, BTN_DOWN, BTN_UP, BTN_RIGHT, BTN_LEFT}), .audio_pwm(AUDIO_PWM), .audio_on(AUDIO_ON), .led(LED_RUN));

    // The memory legs have their registers inside the leg itself, so all of them change at the same moment.
    SB_IO #(.PIN_TYPE(6'b0101_01)) io_a [17:0] (.PACKAGE_PIN(MEM_A), .OUTPUT_CLK(fast), .D_OUT_0(a));
    SB_IO #(.PIN_TYPE(6'b0101_01)) io_be [3:0] (.PACKAGE_PIN(MEM_BE_N), .OUTPUT_CLK(fast), .D_OUT_0(be_n));
    SB_IO #(.PIN_TYPE(6'b0101_01)) io_oe (.PACKAGE_PIN(MEM_OE_N), .OUTPUT_CLK(fast), .D_OUT_0(oe_n));
    SB_IO #(.PIN_TYPE(6'b0100_01)) io_we (.PACKAGE_PIN(MEM_WE_N), .OUTPUT_CLK(fast), .D_OUT_0(we_n), .D_OUT_1(we_n)); // follows on both clock edges
    SB_IO #(.PIN_TYPE(6'b1101_00)) io_d [31:0] (.PACKAGE_PIN(MEM_D), .INPUT_CLK(fast), .OUTPUT_CLK(fast), .OUTPUT_ENABLE(drive), .D_OUT_0(d_out), .D_IN_0(d_in));
    assign MEM_CE_N = 1'b0;
    assign LCD_CS_N = 1'b0;
    assign LCD_RD_N = 1'b1;
    assign UART_TX  = 1'b1;                  // nothing uses the serial plug yet
endmodule
