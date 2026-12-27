# What is real, and what is simplified

## The same machine at every depth

There is one machine. Its state lives in two simulators that can hand over to each other on any clock.

- **Fast simulator** (Rust, `crates/fathom/src/fast.rs`): keeps every flip-flop of the Verilog as a number and steps the pipeline clock by clock. It is used at the Game, Program and Instructions depths.
- **Gate simulator** (`gates.rs`): takes over at the Processor depth and below. All 1,676 flip-flops are copied across, then all 9,182 cells are worked out on every clock. The fast simulator runs next to it and compares every register. A difference would be shown on the page.

When you set a high clock speed while looking at the chip, the fast simulator runs and the gates show one real clock in many. The page says so.

## Which transistors are simulated

- Every cell of the processor is a network of transistors, 90,712 in total, listed in `synth/cells.txt`.
- For speed, the gate simulator uses one truth table per kind of cell. Those tables are worked out from the transistor network by a switch-level solver (on, off, connected or not), not typed in by hand.
- The cells you look at closely are solved transistor by transistor, inside nodes included, from the real wires around them.
- The voltage curves use the textbook square-law (level 1) equations with typical 180 nm values. They are for one cell at a time. They match LTspice running the same model to within 0.0003 V. That shows the maths is right. It does not show that a factory would get these curves.

## What has no transistors

- The 128 KB memory, the two screen pages, the palette and the circuit that sends the picture out. They are plain storage in the simulators.
- On a real chip the memory would take more transistors than the processor: 128 KB alone is over 6 million.

## The board you see first

The board around the screen is a drawing that shows the parts of the computer. It is not a finished circuit board. Its copper lines do show numbers taken from the running machine: the address of the next instruction, the last word read from memory, and one dot of the picture. They are samples, a few times a second, because the real values change millions of times a second. The controls light when you press them.

## Simplified

- **Time inside a clock.** The ripple you see follows logic depth, the number of gates a signal has passed. Real gates differ in speed, and short false pulses are not shown.
- **Clock and wires.** There is no clock tree and there are no wire delays. Wires are drawn as direct routes, not by a real router.
- **Layout.** Cells are drawn from their transistor list in the usual style. They have not been checked against any factory's rules.
- **Power-on.** Flip-flops start at 0. Real ones start at random and need the reset.
- **Curves.** No body effect, one lumped capacitance per node, ideal input edges of 40 ps.
- **Processor.** RV32I with traps, a timer and `fence.i`. No multiply instructions, no user mode, no optional performance counters.
- **Text output.** `print` goes to the Output panel. The board design has no serial port for it.

## FPGA

**This has not been run on an FPGA.** The Verilog can be synthesised, and the board design in `rtl/soc.v` has been simulated, with its VGA signal compared pixel by pixel with the page. The place-and-route tool says it fits a Lattice ECP5-85F and could run the processor at about 40 MHz, where 12.5 MHz is needed. It is a tight fit: 206 of the 208 memory blocks are used. That is a prediction from software, not a test on hardware.

The same holds for the handheld console in `hardware/`. Its FPGA circuit has run Trench and Solid in simulation, with models of the memory, flash and screen chips made from their datasheets, and the tool says it fits an iCE40HX4K on the board's legs. No board has been made.
