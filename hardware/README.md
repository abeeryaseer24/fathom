# The console board

A handheld that runs Trench on Plumb, our own processor. This is a **draft schematic**. No board has been laid out, ordered or built, and Plumb has never run on a real FPGA.

Open `console/console.kicad_pro` in KiCad 10, or read [console.pdf](console.pdf).

| Sheet | State |
|---|---|
| FPGA, flash, clock, programming plug | Drawn |
| Memory, 1 MB | Drawn |
| Screen | Drawn; the plug order waits for the exact screen module |
| Buttons and speaker | One button drawn, the rest to do by hand |
| Power | To do by hand |

## Why these parts

- **FPGA: iCE40HX4K, TQ144.** Its legs are on the outside, so it can be soldered by hand. Plumb alone takes 2,438 of 7,680 cells and reaches 39.6 MHz in the timing report; it needs 12.5 MHz. Video and the memory controller are not in that number yet.
- **Memory: two 256K x 16 chips, 10 ns.** The FPGA has too little memory inside for the game and two screen pages. Two chips side by side give a whole 32-bit word at once.
- **Screen: ILI9341 with 8 data wires.** Its serial version is rated for about 8 pictures a second at this size. Eight wires allow about 98.

## Files

- `pins.mjs`: which FPGA leg carries which signal. The schematic and `console.pcf` both come from it.
- `schematic.mjs`: writes the sheets. It never overwrites `controls` and `power`, which are drawn by hand.
- `check.mjs`: compares KiCad's own netlist with the pin table and the memory chip's legs.
- `regfile_bram.v`: the register file in the FPGA's memory blocks, to save space. `regfile_test.v` compares it with the original.

## Checked

- KiCad's rule check: 0 errors, 7 warnings. The warnings are the signals waiting for the buttons and speaker sheet.
- 208 FPGA and memory legs: 0 wrong.
- The place-and-route tool accepts all 95 signals on these legs.
- Register file: 1,000,000 random clocks, 0 differences. Trench and Solid with it in the whole computer: 0 wrong pixels.

## Before ordering

Confirm the memory chip's legs, the PLL filter and the power-up order against the current datasheets, and the screen plug against the real module.
