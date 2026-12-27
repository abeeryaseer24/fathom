#!/usr/bin/env bash
# The board design against the simulator: test-soc.sh [program.sea] [frames]
set -e
cd "$(dirname "$0")/.."
P=${1:-programs/solid.sea}; N=${2:-12}
export PATH=/c/msys64/ucrt64/bin:/c/Users/user/.cargo/bin:$PATH VERILATOR_ROOT=C:/msys64/ucrt64/share/verilator
mkdir -p build/soc
cargo run --release -q -p fathom-cli -- frames "$P" build/soc/program.hex build/soc/want.rgb "$N"
rm -rf build/soc/v; mkdir -p build/soc/v
verilator_bin --cc -O3 -Wall -Wno-fatal -Wno-UNUSEDSIGNAL -Wno-DECLFILENAME --public-flat-rw --top-module soc -GPROGRAM='"build/soc/program.hex"' --Mdir build/soc/v rtl/*.v
g++ -O2 -std=c++17 -w -I"$VERILATOR_ROOT/include" -I"$VERILATOR_ROOT/include/vltstd" -Ibuild/soc/v sim/soc.cpp build/soc/v/*.cpp "$VERILATOR_ROOT/include/verilated.cpp" "$VERILATOR_ROOT/include/verilated_threads.cpp" -static -o build/soc/soc.exe
echo "$P"; build/soc/soc.exe build/soc/want.rgb "$N"
