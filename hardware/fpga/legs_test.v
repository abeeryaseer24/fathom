// The real leg cells in console.v, with a simple memory outside: the first program words must arrive in the memory chips and come back.
`timescale 1ns/1ps
module legs_test;
    reg fast = 0; always #13.333 fast = !fast;
    wire [17:0] a; wire [31:0] d; wire ce, oe, we, cs, sck, mosi; wire [3:0] be;
    reg miso = 1;
    console dut (.CLK_25M(1'b0), .MEM_A(a), .MEM_D(d), .MEM_CE_N(ce), .MEM_OE_N(oe), .MEM_WE_N(we), .MEM_BE_N(be), .FLASH_CS_N(cs), .FLASH_SCK(sck), .FLASH_MOSI(mosi), .FLASH_MISO(miso),
        .BTN_LEFT(1'b1), .BTN_RIGHT(1'b1), .BTN_UP(1'b1), .BTN_DOWN(1'b1), .BTN_A(1'b1), .BTN_B(1'b1), .BTN_START(1'b1), .UART_RX(1'b1));
    initial begin force dut.fast = fast; force dut.lock = 1'b1; end
    reg [31:0] cell_ [0:262143];
    assign #10 d = !ce && !oe && we ? cell_[a] : 32'hz;
    integer i, writes = 0, wrong = 0;
    always @(posedge we) if ($time > 1000) begin for (i = 0; i < 4; i = i + 1) if (!be[i]) cell_[a][8*i +: 8] = d[8*i +: 8]; writes = writes + 1; end
    // flash: word n of the program is n * 0x01010101 + 0x12345678
    integer n = 0; wire [31:0] k = (n - 32) / 32; wire [31:0] w = k == 0 ? 32'h48544146 : (k - 2) * 32'h01010101 + 32'h12345678;
    wire [31:0] bytes = {w[7:0], w[15:8], w[23:16], w[31:24]};
    always @(posedge cs) n = 0;
    always @(posedge sck) if (!cs) n = n + 1;
    always @(negedge sck) if (!cs && n >= 32) #6 miso = bytes[31 - n % 32];
    initial begin
        #2000000;
        for (i = 0; i < writes; i = i + 1) if (cell_[i] !== i * 32'h01010101 + 32'h12345678) wrong = wrong + 1;
        if (dut.u_computer.iword !== 32'h12345678) begin wrong = wrong + 1; $display("read back %h", dut.u_computer.iword); end
        $display("legs: %0d words written through the real leg cells, %0d wrong", writes, wrong);
        if (wrong != 0 || writes < 300) $display("FAIL");
        $finish;
    end
endmodule
