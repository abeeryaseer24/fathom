#!/usr/bin/env bash
# Synthesise, place and route the console's circuit for the iCE40HX4K on the board's real legs. Makes build/console/console.bin.
# This proves fit and timing on paper. Nobody has run it on a board.
set -e
cd "$(dirname "$0")/../.."
export PATH=/c/msys64/ucrt64/bin:$PATH
W=build/console; mkdir -p $W
SRC="$(ls rtl/*.v | grep -v -E '/(soc|video|ps2|regfile)\.v') hardware/regfile_bram.v $(ls hardware/fpga/{computer,memory,loader,screen,sound}.v)"
yosys -q -l $W/yosys.log -p "read_verilog $(echo $SRC) hardware/fpga/console.v; synth_ice40 -top console -json $W/console.json"
yosys -q -p "read_verilog $(echo $SRC); synth_ice40 -top computer -noflatten; flatten; write_verilog -noattr $W/netlist.v" &
nextpnr-ice40 --hx8k --package tq144:4k --json $W/console.json --pcf hardware/console.pcf --pcf-allow-unconstrained --seed ${SEED:-1} \
  --asc $W/console.asc --report $W/fit.json -q -l $W/pnr.log
wait
icepack $W/console.asc $W/console.bin
node hardware/fpga/timing.mjs $W/fit.json $W/pnr.log
D=C:/msys64/ucrt64/share/yosys
iverilog -g2012 -DNO_ICE40_DEFAULT_ASSIGNMENTS -o $W/legs.vvp hardware/fpga/legs_test.v hardware/fpga/console.v $SRC "$D/ice40/cells_sim.v"
vvp -n $W/legs.vvp | tee $W/legs.txt; ! grep -q FAIL $W/legs.txt
