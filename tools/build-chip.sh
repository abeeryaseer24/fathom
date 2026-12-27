#!/usr/bin/env bash
# Verilog -> gates -> placed chip for the page.
set -e
cd "$(dirname "$0")/.."
export PATH=/c/msys64/ucrt64/bin:$PATH
node tools/cells.mjs
yosys -q -l build/yosys.log synth/synth.ys 2>&1 | grep -v "ABC:" || true
node tools/netlist.mjs
