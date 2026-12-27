# Fathom: plan

One machine, six depths. Zooming never swaps in a different animation; it shows another part of the same state.

| Depth | You see | State comes from |
|---|---|---|
| Game | 320x240 screen | framebuffer memory of the machine |
| Program | Sea source with the live line | program counter, through the compiler's line table |
| Instructions | assembly and the 32 bits of each word | program memory |
| Processor | five pipeline stages and buses | pipeline registers |
| Gates | every logic cell of the chip | Yosys netlist, its flip-flops loaded from the running machine |
| Transistors | the CMOS inside every cell | on/off solved from each cell's transistor network |

How they connect:

    game.sea -> compiler -> assembly -> assembler -> RAM image
                                                       |
    rtl/*.v -> Yosys -> gate netlist -> placement -> gate simulator <-> fast simulator -> screen
                 |                                     |
              Verilator                         transistor networks

## Why RV32I and not an instruction set of our own
RV32I has an official test suite and independent assemblers, so our work can be checked by tools we did not write.
It is small (about 40 instructions), regular enough to teach, and what a student learns carries over to real chips.
The cost is a slightly awkward immediate encoding, which becomes a lesson instead.

## Biggest risks
1. The levels drift apart. Fast and gate simulators share flip-flop state and are compared cycle by cycle, against Verilator too.
2. Gates are too slow for play. The clock slows with depth; the machine is handed over flip-flop by flip-flop.
3. Tens of thousands of transistors on a phone. Instancing, and detail only near the camera.
4. Claiming too much. RAM and video are behavioural; docs/HONESTY.md lists every simplification.
