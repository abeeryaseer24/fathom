// Which FPGA leg carries which signal. The schematic, the board and the FPGA constraints file are all made from this one table.
// Any signal may use almost any leg, so hardware/place.py picks the legs that keep the wires short and saves them in pinmap.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const range = (n, a, b) => Array.from({ length: b - a + 1 }, (_, i) => `${n}${a + i}`);
export const FIXED = { CLK_25M: 49, FLASH_MOSI: 67, FLASH_MISO: 68, FLASH_SCK: 70, FLASH_CS_N: 71 };
export const LEGS = [1, 2, 3, 4, 7, 8, 9, 10, 11, 12, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 28, 29, 31, 32, 33, 34, 37, 38, 39, 41, 42, 43, 44, 45, 47, 48, 52, 55, 56, 60, 61, 62,
  73, 74, 75, 76, 78, 79, 80, 81, 82, 83, 84, 85, 87, 88, 90, 91, 93, 94, 95, 96, 97, 98, 99, 101, 102, 104, 105, 106, 107,
  110, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 124, 125, 128, 129, 130, 134, 135, 136, 137, 138, 139, 141, 142, 143, 144];
export const SIGNALS = [...range('MEM_D', 0, 31), ...range('MEM_A', 0, 17), 'MEM_CE_N', 'MEM_OE_N', 'MEM_WE_N', ...range('MEM_BE_N', 0, 3), 'LED_RUN', ...range('LCD_D', 0, 7), 'LCD_WR_N', 'LCD_RD_N', 'LCD_DC', 'LCD_CS_N', 'LCD_RST_N', 'LCD_BACKLIGHT',
  'BTN_LEFT', 'BTN_RIGHT', 'BTN_UP', 'BTN_DOWN', 'BTN_A', 'BTN_B', 'BTN_START', 'AUDIO_PWM', 'AUDIO_ON', 'UART_TX', 'UART_RX', ...range('EXTRA', 0, 7)];
const MAP = 'hardware/pinmap.json', chosen = existsSync(MAP) ? JSON.parse(readFileSync(MAP, 'utf8')) : Object.fromEntries(SIGNALS.map((n, i) => [n, LEGS[i]]));
for (const n of SIGNALS) if (!LEGS.includes(chosen[n])) throw new Error(`${n} is on leg ${chosen[n]}, which cannot carry it`);
export const PINS = new Map([...SIGNALS.map(n => [chosen[n], n]), ...Object.entries(FIXED).map(([n, p]) => [p, n])]);
if (PINS.size !== SIGNALS.length + Object.keys(FIXED).length) throw new Error('two signals share a leg');
if (process.argv[1]?.endsWith('pins.mjs')) {
  writeFileSync('hardware/console.pcf', '# Made by hardware/pins.mjs\n' + [...PINS].map(([p, n]) => `set_io ${n.replace(/^(MEM_D|MEM_A|MEM_BE_N|LCD_D)(\d+)$/, '$1[$2]')} ${p}\n`).join(''));
  console.log(PINS.size, 'pins');
}
