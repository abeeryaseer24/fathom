// Both register files get the same random traffic; their answers must match just before every clock edge.
module test;
  reg clk = 1, wen = 0; reg [4:0] wa = 0, r1 = 0, r2 = 0; reg [31:0] wd = 0; wire [31:0] a1, a2, b1, b2; integer i, bad = 0, seen = 0;
  regfile_ref a (clk, wen, wa, wd, r1, r2, a1, a2);
  regfile     b (clk, wen, wa, wd, r1, r2, b1, b2);
  initial begin
    for (i = 0; i < 1000000; i = i + 1) begin
      #1 wen = $random; wa = $random; wd = $random; r1 = $random; r2 = ($random & 1) ? wa : $random;
      #4 clk = 0; #4 if (a1 !== b1 || a2 !== b2) bad = bad + 1; if (a1 != 0) seen = seen + 1; #1 clk = 1;
    end
    $display("%0d clocks, %0d with a value other than zero, %0d differences", i, seen, bad); $finish;
  end
endmodule
