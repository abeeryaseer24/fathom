#!/usr/bin/env bash
# Synthesise, place and route the whole computer for a Lattice ECP5-85F. This checks fit and timing only: nobody has run it on a board.
set -e
cd "$(dirname "$0")/.."
export PATH=/c/msys64/ucrt64/bin:$PATH
[ -f build/soc/program.hex ] || { echo "run tools/test-soc.sh first"; exit 1; }
yosys -q -l build/soc/yosys.log synth/fit.ys
nextpnr-ecp5 --85k --package CABGA381 --json build/soc/soc.json --lpf-allow-unconstrained --freq 25 --timing-allow-fail --report build/soc/fit.json -q -l build/soc/pnr.log
grep -E "DP16KD|TRELLIS_FF|LUT4|TRELLIS_COMB|Max frequency" build/soc/pnr.log | tail -8
