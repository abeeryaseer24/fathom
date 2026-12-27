#!/usr/bin/env bash
# Makes the whole board again from the scripts: drawing, placement, copper, checks, factory files. About a minute.
set -e
cd "$(dirname "$0")/.."
KICAD=${KICAD:-/f/KiCad/bin}; K=$KICAD/kicad-cli.exe; T=build/board; C=hardware/console/console; export PATH=/c/msys64/ucrt64/bin:$PATH
mkdir -p $T
node hardware/schematic.mjs
node hardware/pins.mjs
$K sch erc --severity-all --exit-code-violations -o $T/erc.rpt $C.kicad_sch | head -1
$K sch export netlist --format kicadxml -o $T/net.xml $C.kicad_sch >/dev/null
node hardware/check.mjs $T/net.xml
$KICAD/python.exe hardware/place.py $T/net.xml $T/placed.kicad_pcb $T/geometry.txt
g++ -O3 -march=native -std=c++17 -static -o $T/route.exe hardware/route.cpp
$T/route.exe $T/geometry.txt $T/tracks.txt 100 | tail -1
$KICAD/python.exe hardware/finish.py $T/placed.kicad_pcb $T/tracks.txt $C.kicad_pcb
node hardware/schematic.mjs   # KiCad's Python resets the rules file, so write it again
$K pcb drc --severity-all --schematic-parity --exit-code-violations -o $T/drc.rpt $C.kicad_pcb | head -3
rm -rf hardware/factory; mkdir -p hardware/factory/gerbers
$K pcb export gerbers --layers F.Cu,In1.Cu,In2.Cu,B.Cu,F.Mask,B.Mask,F.Paste,B.Paste,F.SilkS,B.SilkS,Edge.Cuts -o hardware/factory/gerbers/ $C.kicad_pcb >/dev/null
$K pcb export drill -o hardware/factory/gerbers/ $C.kicad_pcb >/dev/null
$K pcb export pos --format csv --units mm --smd-only -o hardware/factory/positions.csv $C.kicad_pcb >/dev/null
$K sch export bom --fields 'Reference,Value,Footprint,${QUANTITY}' --labels 'Parts,Value,Footprint,Count' --group-by Value,Footprint --ref-range-delimiter '' -o hardware/factory/parts.csv $C.kicad_sch >/dev/null
$K sch export pdf -o hardware/console.pdf $C.kicad_sch >/dev/null
echo "board, factory files and checks done"
