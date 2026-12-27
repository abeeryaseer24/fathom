// Which FPGA leg carries which signal. The schematic and the FPGA constraints file are both made from this one table.
import { writeFileSync } from 'node:fs';
const range = (n, a, b) => Array.from({ length: b - a + 1 }, (_, i) => `${n}${a + i}`);
const side = (pins, nets) => { if (nets.length > pins.length) throw new Error('too many signals on one side'); return nets.map((n, i) => [pins[i], n]); };
const LEFT = [1, 2, 3, 4, 7, 8, 9, 10, 11, 12, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 28, 29, 31, 32, 33, 34];
const BOTTOM = [37, 38, 39, 41, 42, 43, 44, 45, 47, 48, 52, 55, 56, 60, 61, 62, 63, 64];
const RIGHT = [73, 74, 75, 76, 78, 79, 80, 81, 82, 83, 84, 85, 87, 88, 90, 91, 93, 94, 95, 96, 97, 98, 99, 101, 102, 104, 105, 106, 107];
const TOP = [110, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 124, 125, 128, 129, 130, 134, 135, 136, 137, 138, 139, 141, 142, 143, 144];
export const PINS = new Map([
  ...side(LEFT, [...range('MEM_D', 0, 15), ...range('EXTRA', 0, 7)]),                                    // low half of each word, spare pins
  ...side(TOP, [...range('MEM_A', 0, 17), 'MEM_CE_N', 'MEM_OE_N', 'MEM_WE_N', ...range('MEM_BE_N', 0, 3), 'LED_RUN']),
  ...side(RIGHT, [...range('MEM_D', 16, 31), ...range('LCD_D', 0, 7), 'LCD_WR_N', 'LCD_RD_N', 'LCD_DC', 'LCD_CS_N', 'LCD_RST_N']),
  ...side(BOTTOM, ['BTN_LEFT', 'BTN_RIGHT', 'BTN_UP', 'BTN_DOWN', 'BTN_A', 'BTN_B', 'BTN_START', 'LCD_BACKLIGHT', 'AUDIO_PWM', 'UART_TX', 'UART_RX']),
  [49, 'CLK_25M'], [67, 'FLASH_MOSI'], [68, 'FLASH_MISO'], [70, 'FLASH_SCK'], [71, 'FLASH_CS_N'],
]);
if (new Set(PINS.values()).size !== PINS.size) throw new Error('a signal is used twice');
if (process.argv[1]?.endsWith('pins.mjs')) {
  writeFileSync('hardware/console.pcf', '# Made by hardware/pins.mjs\n' + [...PINS].map(([p, n]) => `set_io ${n} ${p}\n`).join(''));
  // a small circuit that uses every pin, only to ask the place-and-route tool whether the choice is legal
  const io = [...PINS.values()], both = io.filter(n => /^MEM_D|^EXTRA/.test(n)), inp = io.filter(n => /BTN|UART_RX|MISO|CLK/.test(n)), out = io.filter(n => !both.includes(n) && !inp.includes(n));
  writeFileSync('build/fit/pins.v', `module top(${[...inp.map(n => 'input ' + n), ...out.map(n => 'output ' + n), ...both.map(n => 'inout ' + n)].join(', ')});
wire clk, fast, lock; SB_PLL40_CORE #(.FEEDBACK_PATH("SIMPLE"), .DIVR(4'd0), .DIVF(7'd23), .DIVQ(3'd4), .FILTER_RANGE(3'd2)) pll (.REFERENCECLK(CLK_25M), .PLLOUTGLOBAL(fast), .LOCK(lock), .RESETB(1'b1), .BYPASS(1'b0));
reg [${out.length + both.length}:0] s; reg [${both.length - 1}:0] q; wire [${both.length - 1}:0] r; always @(posedge fast) begin s <= {s, ^{q, ${inp.filter(n => n !== 'CLK_25M').join(', ')}, lock}}; q <= r; end
${out.map((n, i) => `assign ${n} = s[${i}];`).join('\n')}
${both.map((n, i) => `SB_IO #(.PIN_TYPE(6'b1010_01)) b${i} (.PACKAGE_PIN(${n}), .OUTPUT_ENABLE(s[0]), .D_OUT_0(s[${out.length + i}]), .D_IN_0(r[${i}]));`).join('\n')}
endmodule\n`);
  console.log(PINS.size, 'pins');
}
