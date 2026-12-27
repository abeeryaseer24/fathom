# Fathom

One computer, from a game down to the transistors, running in a web page.

**[Open it in your browser](https://abeeryaseer24.github.io/fathom/)**

Play the game, then scroll. You go into a pixel, to the line of the program that drew it, to the instructions made from that line, to the processor running them, to its gates, and to single transistors switching. Every depth shows the real state of the same running machine.

| Part | Name | Where |
| --- | --- | --- |
| Processor, RISC-V RV32I, five stages, Verilog | Plumb | `rtl/` |
| Cells made of transistors | | `synth/cells.txt` |
| Fast, gate-level and switch-level simulators, Rust | | `crates/fathom/` |
| Assembler and compiler for a small C-like language | Sea | `crates/fathom/src/asm.rs`, `sea/` |
| Game, drawing demo, program to change | Trench, Solid, Yours | `programs/` |
| The page | | `web/` |

[What is real and what is simplified](docs/HONESTY.md) | [The plan and design choices](docs/PLAN.md)

Press **Show me how it works** on the page to follow one dot of the game from the picture down to the switches that made it.

![The console board, a computer drawing](hardware/pictures/console.png)

The same computer as a handheld board, designed in KiCad: [hardware](hardware/README.md). Not built yet.

## Run it on your own PC

```
cd web
npm install
npm run dev
```

Then open http://localhost:5190. The built chip and WebAssembly files are in the repository, so this needs only Node.

## Controls

- Scroll, pinch, or use the list on the left to change depth. Drag to move.
- Arrow keys steer, Space is A, X is B, Enter is Start.
- `.` steps forward and `,` steps back. A step is a frame, a line, an instruction or a clock, depending on depth.
- Click a line number to set a breakpoint.

## Rebuild and test

The scripts expect Windows with MSYS2 (Yosys, Verilator, nextpnr, RISC-V binutils) and Rust with the `wasm32-unknown-unknown` target.

| Command | What it does |
| --- | --- |
| `bash tools/build-chip.sh` | Verilog to gates to layout |
| `bash tools/build-verilator.sh` | Verilog simulator used as the reference |
| `bash tools/build-web.sh` | WebAssembly and the page |
| `cargo test --release` | Transistor networks against their logic, and more |
| `cargo run --release -p fathom-cli -- verify 1500` | Official RISC-V tests, then random programs on all simulators and the Verilog |
| `cargo run --release -p fathom-cli -- asm` | Assembler against GNU `as` |
| `cargo run --release -p fathom-cli -- sea 800` | Compiler against GCC |
| `cargo run --release -p fathom-cli -- spice` | Waveforms against LTspice |
| `bash tools/test-soc.sh programs/trench.sea` | Board design: every VGA pixel, and the keyboard |
| `bash tools/fit.sh` | Fit and timing for an ECP5-85F |

## Results

Last full run, on the code in this commit:

- **Official RISC-V tests:** 101 pass, 0 fail. 13 do not apply to this processor; `tests/not-applicable.tsv` gives the reason for each.
- **Random programs:** 1,500 programs, 3.4 million instructions, 0 differences. The Verilog, the fast simulator and the gates are compared on every clock.
- **Assembler:** 14,738 instruction words, all the same as GNU `as`.
- **Compiler:** 800 random programs, all the same result as GCC.
- **Transistor curves:** 94 transitions, at most 0.0003 V away from LTspice.
- **Board design:** every VGA pixel matches the page's picture for all three programs, after the first page flip. Before that a program draws on the visible page, so the moving beam can catch it half drawn.
- **FPGA fit:** fits an ECP5-85F on paper (206 of 208 memory blocks). Not tested on a board.
- **Console board:** a full KiCad design in [hardware](hardware/README.md), with 0 rule errors and 0 open connections. Its FPGA circuit runs Trench and Solid in simulation with 0 wrong dots and fits the chip. It has not been built.
