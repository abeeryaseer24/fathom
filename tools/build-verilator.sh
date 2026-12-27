#!/usr/bin/env bash
# Verilog -> C++ -> build/plumb_sim.exe. Calls verilator_bin directly (the Perl wrapper needs modules MSYS2 lacks).
set -e
cd "$(dirname "$0")/.."
export PATH=/c/msys64/ucrt64/bin:$PATH VERILATOR_ROOT=C:/msys64/ucrt64/share/verilator
rm -rf build/ver; mkdir -p build/ver
verilator_bin --cc -O3 -Wall -Wno-fatal -Wno-UNUSEDSIGNAL -Wno-DECLFILENAME --top-module plumb --Mdir build/ver rtl/{fetch,if_id,decoder,regfile,hazard,id_ex,forward,alu,branch,store_align,csr,ex_mem,load_align,mem_wb,io,plumb}.v
g++ -O2 -std=c++17 -I"$VERILATOR_ROOT/include" -Ibuild/ver sim/harness.cpp build/ver/*.cpp "$VERILATOR_ROOT/include/verilated.cpp" "$VERILATOR_ROOT/include/verilated_threads.cpp" -static -o build/plumb_sim.exe
