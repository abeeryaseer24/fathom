# The console board

![The console](pictures/console.png)

A handheld that is designed to run Trench on Plumb, our own processor. 156 x 74 mm, four copper layers, 101 parts.

**This is a finished layout on paper.** No board has been ordered or built, no person has reviewed it for manufacture, and Plumb has never run on a real FPGA. The pictures are computer drawings.

| Under the screen | Back |
|---|---|
| ![Chips](pictures/chips.png) | ![Back](pictures/back.png) |

Open `console/console.kicad_pro` in KiCad 10, or read the circuit in [console.pdf](console.pdf).

## Why these parts

- **FPGA: iCE40HX4K, TQ144.** Its legs are on the outside, so it can be soldered by hand. Plumb alone takes 2,438 of 7,680 cells and reaches 39.6 MHz in the timing report; it needs 12.5 MHz.
- **Memory: two 256K x 16 chips, 10 ns.** The FPGA has too little memory inside for the game and two screen pages. Two chips side by side give a whole 32-bit word at once.
- **Screen: Adafruit 1770, 320 x 240, 8 data wires.** Its serial way is rated for about 8 pictures a second. Eight wires allow about 98. It plugs in over the chips.
- **Power: USB-C or one lithium cell.** With USB in, the board runs from USB and the cell only charges, at about 300 mA. The 1.2 V supply starts before the 3.3 V one, as the FPGA wants.
- **Inner layers:** one whole sheet of ground and one of 3.3 V. Signals run on the outside.

## How it is made

`bash hardware/build.sh` makes everything again in about a minute.

- `schematic.mjs`: the circuit. `pins.mjs` and `pinmap.json`: which FPGA leg carries which signal.
- `legs.mjs`: chooses those legs, so that wires stay short and cross little.
- `place.py`: where each part sits. `finish.py`: copper sheets, labels and the picture on the back.
- `route.cpp`: draws the copper. Each net finds its own cheapest path; where two want the same place, that place gets dearer and they try again.
- `check.mjs`: compares KiCad's netlist with the pin table and the memory chip's legs.
- `regfile_bram.v`: the register file in the FPGA's memory blocks, to save space.
- `factory/`: files a board maker asks for, and the parts list.

These scripts overwrite the KiCad files. If you edit the board by hand in KiCad, stop using `build.sh`.

## Checked

- KiCad: 0 circuit errors, 0 board rule errors, 0 open connections, 0 differences between circuit and board. A copy broken on purpose was caught.
- 209 FPGA and memory legs: 0 wrong. The memory legs follow the chip's own datasheet.
- The place-and-route tool accepts all 96 signals on these legs, with the clock on leg 49.
- Register file: 1,000,000 random clocks, 0 differences. Trench and Solid with it in the whole computer: 0 wrong pixels.

## Before ordering

1. Have someone with board experience look it over.
2. Finish the FPGA side: the memory controller, the screen driver and sound do not exist yet, so the full circuit has not been shown to fit.
3. Check the FPGA's supply filter and start-up order against Lattice's current checklist, TN1252.
4. Hold the real screen module, battery plug and power switch against the drawing. Battery plugs are often wired the other way round, and a wrong one can damage the board or the cell.
5. The battery must have its own protection circuit.
