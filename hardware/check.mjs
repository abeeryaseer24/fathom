// Reads the netlist KiCad itself produced and compares every FPGA leg and memory leg with what it should be.
import { readFileSync } from 'node:fs';
import { PINS } from './pins.mjs';
const x = readFileSync(process.argv[2], 'utf8'), at = {};
for (const n of x.matchAll(/<net [^>]*name="([^"]*)"[^>]*>([\s\S]*?)<\/net>/g)) for (const p of n[2].matchAll(/ref="([^"]+)" pin="([^"]+)"/g)) (at[p[1]] ??= {})[p[2]] = n[1].replace(/^\//, '');
let bad = 0, ok = 0; const want = (ref, pin, net) => { if (at[ref]?.[pin] === net) ok++; else { bad++; console.log(`${ref} leg ${pin}: is ${at[ref]?.[pin]}, should be ${net}`); } };
for (const [p, n] of PINS) want('U1', p, n);
for (const [net, pins] of Object.entries({ GND: [5, 13, 14, 59, 69, 86, 103, 132, 140], '+1V2': [27, 40, 92, 111], '+3V3': [6, 30, 46, 57, 72, 89, 100, 108, 123, 131], VCCPLL: [54, 126], GNDPLL: [53, 127] })) for (const p of pins) want('U1', p, net);
// ISSI 256K x 16, 44-pin TSOP II, legs 1 to 44
const SRAM = 'A0 A1 A2 A3 A4 CE D0 D1 D2 D3 V G D4 D5 D6 D7 WE A5 A6 A7 A8 A9 A10 A11 A12 A13 A14 NC D8 D9 D10 D11 V G D12 D13 D14 D15 LB UB OE A15 A16 A17'.split(' ');
[['U3', 0], ['U4', 1]].forEach(([u, hi]) => SRAM.forEach((n, i) => { if (n !== 'NC') want(u, i + 1, { V: '+3V3', G: 'GND', CE: 'MEM_CE_N', OE: 'MEM_OE_N', WE: 'MEM_WE_N', LB: 'MEM_BE_N' + 2 * hi, UB: 'MEM_BE_N' + (2 * hi + 1) }[n] ?? (n[0] === 'A' ? 'MEM_' + n : 'MEM_D' + (+n.slice(1) + 16 * hi))); }));
console.log(`${ok} legs right, ${bad} wrong`); process.exit(bad ? 1 : 0);
