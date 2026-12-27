# The console board

![The console](pictures/console.png)

A handheld that is designed to run Trench on Plumb, our own processor. 156 x 74 mm, four copper layers, 101 parts.

**This is a finished layout on paper.** No board has been ordered or built, no person has reviewed it for manufacture, and Plumb has never run on a real FPGA. The pictures are computer drawings.

| Under the screen | Back |
|---|---|
| ![Chips](pictures/chips.png) | ![Back](pictures/back.png) |

Open `console/console.kicad_pro` in KiCad 10, or read the circuit in [console.pdf](console.pdf).

## Why these parts

- **FPGA: iCE40HX4K, TQ144.** Its legs are on the outside, so it can be soldered by hand. The whole computer takes 3,480 of its 7,680 cells.
- **Memory: two 256K x 16 chips, 10 ns.** The FPGA has too little memory inside for the game and two screen pages. Two chips side by side give a whole 32-bit word at once.
- **Screen: Adafruit 1770, 320 x 240, 8 data wires.** Its serial way is rated for about 8 pictures a second. Eight wires allow about 98. It plugs in over the chips.
- **Power: USB-C or one lithium cell.** With USB in, the board runs from USB and the cell only charges, at about 300 mA. The 1.2 V supply starts before the 3.3 V one, as the FPGA wants.
- **Inner layers:** one whole sheet of ground and one of 3.3 V. Signals run on the outside.

## The circuit inside the FPGA

It is in [fpga](fpga/). It gives Plumb the same memory at the same clock as the VGA version in `rtl/soc.v`, so programs run the same, clock for clock.

- `memory.v`: one processor clock is 80 ns. The memory chips get three turns in that time: next instruction, data, four dots for the screen.
- `screen.v`: wakes the screen, then sends a whole picture after every frame tick, one byte in each clock. That takes about 13 of the 16.8 ms.
- `loader.v`: copies the program from the flash chip into memory, checks its sum, then lets Plumb start, about 0.27 s after the FPGA is ready. If the sum is wrong, the light blinks.
- `sound.v`: one tone, set with `tone(hertz, loudness)` in Sea. The games do not use it yet.
- `console.v`: the legs and the clock. `computer.v` joins everything.

| Command | What it does |
|---|---|
| `bash hardware/fpga/test.sh` | Runs Trench, Solid and a button and sound test with models of the real chips around the circuit |
| `bash hardware/fpga/fit.sh` | Fits it into the FPGA on the board's legs, checks timing, makes `build/console/console.bin` |
| `bash hardware/fpga/test.sh build/console/netlist.v` | The same tests on the finished gates |
| `node hardware/fpga/flash.mjs program.hex flash.bin build/console/console.bin` | Makes the contents of the flash chip |
| `node hardware/package.mjs` | Puts the files for ordering and soldering in one folder |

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

- FPGA circuit, in simulation with the datasheet limits of the memory, flash and screen chips:
  - Trench 768,000 dots and Solid 844,800 dots after the first page flip: 0 wrong. The screen has 16 bits for each dot, so the simulator's colours are cut to 16 bits first.
  - All seven buttons with bouncing contacts, a 440 Hz tone (439.6 measured) and start-up: right. One wrong byte in the flash is caught, and so is memory that is too slow.
  - The same tests, with fewer pictures, pass on the synthesised gates. That run takes about three minutes.
- Fit: 3,480 of 7,680 cells, 9 of 32 memory blocks. Fast clock 98 MHz, 37.5 needed. Processor clock 41 MHz, 12.5 needed. No leg had to move.

## What simulation cannot show

- The screen module has its own level shifters. Their delay is not in the model. The signals have 27 ns or more to spare for the chip's 10 ns rules.
- Which way up the picture is. If it is upside down, change `TURN` in `screen.v` from 28 to E8.
- The screen refreshes on its own clock, so a moving picture may show a faint tear.
- Noise, supply dips and soldering faults.

## Before ordering

1. Have someone with board experience look it over.
2. Check the FPGA's supply filter and start-up order against Lattice's current checklist, TN1252.
3. Hold the real screen module, battery plug and power switch against the drawing. Battery plugs are often wired the other way round, and a wrong one can damage the board or the cell.
4. The battery must have its own protection circuit.
