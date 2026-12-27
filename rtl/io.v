// On-chip devices: timer, buttons, last typed key, frame counter, video page.
module io (
    input  wire        clk, rst,
    input  wire        sel,            // access in Execute to 0x2xxxxxxx
    input  wire        we,             // full-word writes only
    input  wire [4:2]  addr,
    input  wire [31:0] wdata,
    output reg  [31:0] rdata,          // one cycle later, like the RAM
    output reg         rsel,
    input  wire [15:0] buttons,
    input  wire        key_strobe,
    input  wire [7:0]  key_code,
    input  wire        frame_tick,
    output wire        irq_timer, irq_key,
    output reg         video_page
);
    reg [31:0] mtime, mtimecmp;
    reg [15:0] btn, frame;
    reg [7:0]  key;
    reg        key_ready;
    wire [31:0] left = mtime - mtimecmp;
    assign irq_timer = !left[31];
    assign irq_key   = key_ready;

    always @(posedge clk) begin
        rsel <= sel && !rst;
        btn  <= buttons;
        case (addr)
            3'd0: rdata <= mtime;
            3'd1: rdata <= mtimecmp;
            3'd2: rdata <= {16'd0, btn};
            3'd3: rdata <= {23'd0, key_ready, key};
            3'd4: rdata <= {31'd0, video_page};
            3'd6: rdata <= {16'd0, frame};
            default: rdata <= 32'd0;
        endcase
        if (rst) begin
            mtime <= 32'd0; mtimecmp <= 32'd0; frame <= 16'd0;
            key <= 8'd0; key_ready <= 1'b0; video_page <= 1'b0;
        end else begin
            mtime <= mtime + 32'd1;
            if (frame_tick) frame <= frame + 16'd1;
            if (sel && we && addr == 3'd1) mtimecmp <= wdata;
            if (sel && we && addr == 3'd4) video_page <= wdata[0];
            if (key_strobe) begin key <= key_code; key_ready <= 1'b1; end
            else if (sel && we && addr == 3'd3) key_ready <= 1'b0;
        end
    end
    initial begin
        mtime = 0; mtimecmp = 0; frame = 0; key = 0; key_ready = 0; video_page = 0; rsel = 0; rdata = 0; btn = 0;
    end
endmodule
