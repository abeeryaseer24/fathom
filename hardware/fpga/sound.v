// One tone. The program writes one word: bits 0 to 15 are the pitch in steps of 0.745 Hz, bits 16 to 23 the loudness.
module sound (
    input  wire        clk, rst,
    input  wire        write,
    input  wire [23:0] value,
    input  wire        fast,
    input  wire        sync,        // a moment when signals from clk are steady
    output reg         pwm,         // 146,000 pulses a second; their width is the sound
    output reg         on
);
    reg [23:0] tone;
    reg [15:0] wave;
    reg [7:0]  div, level;
    always @(posedge clk) begin
        div <= div + 8'd1;
        if (&div) begin
            wave  <= wave + tone[15:0];
            level <= wave[15] ? 8'd128 + {1'b0, tone[23:17]} : 8'd128 - {1'b0, tone[23:17]};
        end
        if (write) begin tone <= value; on <= 1'b1; end
        if (rst) begin tone <= 24'd0; on <= 1'b0; end
    end
    reg [7:0] count, width;
    always @(posedge fast) begin
        count <= count + 8'd1;
        if (sync) width <= level;
        pwm <= count < width;
    end
    initial begin tone = 0; wave = 0; div = 0; level = 128; count = 0; width = 128; pwm = 0; on = 0; end
endmodule
