// A PS/2 keyboard: turns its serial signal into held buttons and typed characters.
module ps2 (
    input  wire        clk, rst,
    input  wire        ps2_clk, ps2_data,
    output reg  [15:0] buttons,     // left right up down A B start, held while the key is down
    output reg         key_strobe,
    output reg  [7:0]  key_code
);
    // Bring both wires into our clock and wait for the keyboard's clock to fall.
    reg [2:0] c;
    reg [1:0] d;
    reg [10:0] frame;
    reg [3:0]  count;
    reg [15:0] quiet;
    reg        got;
    reg [7:0]  code;
    wire fall = c[2] && !c[1];
    wire [10:0] next = {d[1], frame[10:1]};
    always @(posedge clk) begin
        c <= {c[1:0], ps2_clk};
        d <= {d[0], ps2_data};
        got <= 1'b0;
        if (rst) begin count <= 4'd0; quiet <= 16'd0; end
        else if (fall) begin
            frame <= next;
            quiet <= 16'd0;
            if (count == 4'd10) begin
                count <= 4'd0;
                // start 0, eight bits, odd parity, stop 1
                if (!next[0] && next[10] && ^next[9:1]) begin got <= 1'b1; code <= next[8:1]; end
            end else count <= count + 4'd1;
        end else if (quiet == 16'hffff) count <= 4'd0; // a broken frame is dropped after 5 ms
        else quiet <= quiet + 16'd1;
    end

    reg ext, brk;
    reg [15:0] which;
    always @(*) case (code)
        8'h6b: which = 16'd1;           // left
        8'h74: which = 16'd2;           // right
        8'h75: which = 16'd4;           // up
        8'h72: which = 16'd8;           // down
        8'h29, 8'h1a: which = 16'd16;   // space or Z is A
        8'h22: which = 16'd32;          // X is B
        8'h5a: which = 16'd64;          // Enter is start
        default: which = 16'd0;
    endcase
    reg [7:0] ascii;
    always @(*) case (code)
        8'h1c: ascii = "a"; 8'h32: ascii = "b"; 8'h21: ascii = "c"; 8'h23: ascii = "d"; 8'h24: ascii = "e"; 8'h2b: ascii = "f";
        8'h34: ascii = "g"; 8'h33: ascii = "h"; 8'h43: ascii = "i"; 8'h3b: ascii = "j"; 8'h42: ascii = "k"; 8'h4b: ascii = "l";
        8'h3a: ascii = "m"; 8'h31: ascii = "n"; 8'h44: ascii = "o"; 8'h4d: ascii = "p"; 8'h15: ascii = "q"; 8'h2d: ascii = "r";
        8'h1b: ascii = "s"; 8'h2c: ascii = "t"; 8'h3c: ascii = "u"; 8'h2a: ascii = "v"; 8'h1d: ascii = "w"; 8'h22: ascii = "x";
        8'h35: ascii = "y"; 8'h1a: ascii = "z"; 8'h45: ascii = "0"; 8'h16: ascii = "1"; 8'h1e: ascii = "2"; 8'h26: ascii = "3";
        8'h25: ascii = "4"; 8'h2e: ascii = "5"; 8'h36: ascii = "6"; 8'h3d: ascii = "7"; 8'h3e: ascii = "8"; 8'h46: ascii = "9";
        8'h29: ascii = " "; 8'h5a: ascii = 8'd10; 8'h66: ascii = 8'd8;
        default: ascii = 8'd0;
    endcase
    always @(posedge clk) begin
        key_strobe <= 1'b0;
        if (rst) begin buttons <= 16'd0; ext <= 1'b0; brk <= 1'b0; end
        else if (got) begin
            if (code == 8'he0) ext <= 1'b1;
            else if (code == 8'hf0) brk <= 1'b1;
            else begin
                ext <= 1'b0; brk <= 1'b0;
                buttons <= brk ? buttons & ~which : buttons | which;
                if (!brk && !ext && ascii != 8'd0) begin key_strobe <= 1'b1; key_code <= ascii; end
            end
        end
    end
    initial begin c = 7; d = 3; frame = 0; count = 0; quiet = 0; got = 0; code = 0; ext = 0; brk = 0; buttons = 0; key_strobe = 0; key_code = 0; end
endmodule
