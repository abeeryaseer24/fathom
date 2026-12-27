// Reads the place-and-route report and checks each kind of path against the time the design really gives it (see memory.v).
import { readFileSync } from 'node:fs';
const r = JSON.parse(readFileSync(process.argv[2], 'utf8')), T = 1000 / 37.5, CLK = 'u_computer.clk', clean = s => s.replace(/_\$glb_clk/, '');
const f = Object.fromEntries(Object.entries(r.fmax).map(([k, v]) => [clean(k), v.achieved]));
const path = (a, b) => r.critical_paths.filter(p => clean(p.from) === a && clean(p.to) === b).map(p => p.path.reduce((s, x) => s + x.delay, 0))[0] ?? 0;
// clk rises up to 5 ns after fast, because fast makes it. That time is taken off.
const rows = [['fast clock (MHz, at least)', f.fast, 37.5, 1], ['processor clock (MHz, at least; high for a third of the time)', f[CLK], 18.75, 1],
  ['processor to memory legs (ns, at most)', path('posedge ' + CLK, 'posedge fast'), 2 * T - 5, 0], ['memory to processor (ns, at most)', path('posedge fast', 'posedge ' + CLK), T, 0]];
let bad = 0; for (const [n, got, limit, more] of rows) { const ok = got > 0 && (more ? got >= limit : got <= limit); bad += !ok; console.log(`${ok ? 'ok   ' : 'WRONG'} ${n}: ${got.toFixed(1)}, limit ${limit.toFixed(1)}`); }
for (const [k, n] of [['ICESTORM_LC', 'logic cells'], ['ICESTORM_RAM', 'memory blocks'], ['SB_IO', 'legs']]) console.log(`${n}: ${r.utilization[k].used} of ${r.utilization[k].available}`);
process.exit(bad ? 1 : 0);
