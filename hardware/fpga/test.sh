#!/usr/bin/env bash
# Runs programs on the console board's circuit, with models of the real chips around it. test.sh [netlist.v] tests a finished netlist instead.
set -e
cd "$(dirname "$0")/../.."
export PATH=/c/msys64/ucrt64/bin:$HOME/.cargo/bin:$PATH VERILATOR_ROOT=C:/msys64/ucrt64/share/verilator
W=build/console; mkdir -p $W; N=${FRAMES:-12}
if [ -n "$1" ]; then SRC="$1 C:/msys64/ucrt64/share/yosys/ice40/cells_sim.v"; V=$W/vn; X="-Wno-lint -Wno-UNOPTFLAT -Wno-TIMESCALEMOD -DNO_ICE40_DEFAULT_ASSIGNMENTS"
else SRC="$(ls rtl/*.v | grep -v -E '/(soc|video|ps2|regfile)\.v') hardware/regfile_bram.v $(ls hardware/fpga/{computer,memory,loader,screen,sound}.v)"; V=$W/v; X="-Wall -Wno-UNUSEDSIGNAL -Wno-DECLFILENAME"; fi
rm -rf $V; verilator_bin --cc -O3 --output-split 6000 $X --top-module computer --Mdir $V $SRC
ls $V/*.cpp | xargs -P 12 -I{} sh -c 'g++ -O2 -std=c++17 -w -I"$VERILATOR_ROOT/include" -I"$VERILATOR_ROOT/include/vltstd" -c -o "$1.o" "$1"' _ {}
g++ -O2 -std=c++17 -w -I"$VERILATOR_ROOT/include" -I"$VERILATOR_ROOT/include/vltstd" -I$V hardware/fpga/board.cpp $V/*.o "$VERILATOR_ROOT/include/verilated.cpp" "$VERILATOR_ROOT/include/verilated_threads.cpp" -static -o $V/board.exe
for p in programs/trench programs/solid hardware/fpga/check; do b=$(basename $p)
  cargo run --release -q -p fathom-cli -- frames $p.sea $W/$b.hex $W/$b.rgb $N; node hardware/fpga/flash.mjs $W/$b.hex $W/$b.flash; done
job() { local name=$1 want=$2; shift 2; local r=0; $V/board.exe "$@" > $V/$name.txt 2>&1 || r=1; [ $r = $want ] && echo pass > $V/$name.ok || echo FAIL > $V/$name.ok; }
job trench 0 pictures $W/trench.flash $W/trench.rgb $N &
job solid 0 pictures $W/solid.flash $W/solid.rgb $N &
job panel 0 panel $W/check.flash &
job broken 0 broken $W/check.flash &
job slow 1 pictures $W/trench.flash $W/trench.rgb 1 20 &
wait
for n in trench solid panel broken slow; do echo "$n: $(cat $V/$n.ok)$([ $n = slow ] && echo ' (20 ns memory must be caught)')"; [ $n = slow ] || cat $V/$n.txt; done
! grep -q FAIL $V/*.ok
