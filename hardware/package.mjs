// Collects everything for ordering and soldering the board into one folder: node hardware/package.mjs
import { execFileSync as run } from 'node:child_process';
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, rmSync } from 'node:fs';
const K = (process.env.KICAD ?? 'F:/KiCad/bin') + '/kicad-cli.exe', B = 'hardware/console/console.kicad_pcb', OUT = 'Console board files/', T = 'build/pack/';
for (const d of ['1 board maker', '2 parts', '3 soldering']) mkdirSync(OUT + d, { recursive: true });
mkdirSync(T, { recursive: true });
const zip = OUT + '1 board maker/console-gerbers.zip';
// Windows Explorer cannot open the zip that tar makes from a folder, so PowerShell packs the files.
run('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -Path 'hardware/factory/gerbers/*' -DestinationPath '${zip}' -Force`]);
copyFileSync('hardware/factory/positions.csv', OUT + '1 board maker/positions.csv');
copyFileSync('hardware/factory/parts.csv', OUT + '2 parts/parts.csv');
copyFileSync('hardware/console.pdf', OUT + '3 soldering/circuit.pdf');
run(K, ['pcb', 'export', 'pos', '--format', 'csv', '--units', 'mm', '-o', T + 'all.csv', B]);
run(K, ['pcb', 'export', 'svg', '--mode-single', '--layers', 'F.Mask,Edge.Cuts,F.Silkscreen', '--page-size-mode', '2', '--exclude-drawing-sheet', '-o', T + 'top.svg', B]);
const csv = f => readFileSync(f, 'utf8').trim().split(/\r?\n/).slice(1).map(l => [...l.matchAll(/"([^"]*)"|([^,]+)/g)].map(m => m[1] ?? m[2]));
const at = new Map(csv(T + 'all.csv').map(r => [r[0], [+r[3], -r[4]]]));
const parts = csv('hardware/factory/parts.csv').map(([refs, value, foot]) => ({ refs: refs.split(','), value, foot: foot.split(':')[1].replace(/_Pad.*|_HandSold.*/, '').replaceAll('_', ' ') }));
const missing = parts.flatMap(p => p.refs).filter(r => !at.has(r)); if (missing.length) throw new Error('no position for ' + missing);
// The order to solder in: fine legs first while nothing is in the way, tall parts last.
const steps = [
  ['Power supply', r => /^(J5|F1|Q\d|D2|D3|U[567]|C29|C3[0-9]|R1[3-9]|R30|SW8)$/.test(r), 'Then plug in USB and measure: 3.3 V and 1.2 V must be right before anything else goes on.'],
  ['Chips with fine legs', r => /^U[1234]$/.test(r), 'Match leg 1 to the corner mark on the board. Use plenty of flux, then look for joined legs with a magnifier.'],
  ['Clock and small parts', r => /^(Y|R|C|D1)/.test(r), 'Resistors and these capacitors work either way round. The lights do not.'],
  ['Sound', r => r === 'U8', 'Match leg 1 to the mark.'],
  ['Buttons', r => /^SW/.test(r), ''],
  ['Plugs and screen', () => true, 'Screen last: it covers the chips. Check the battery plug with a meter before connecting a cell. Many are wired the other way round.']];
const done = new Set();
const rows = steps.map(([name, is, note], i) => {
  const g = parts.map(p => ({ ...p, refs: p.refs.filter(r => is(r) && !done.has(r)) })).filter(p => p.refs.length);
  g.forEach(p => p.refs.forEach(r => done.add(r)));
  return `<h2>${i + 1}. ${name}</h2>${note ? `<p>${note}</p>` : ''}` + g.map(p => `<label data-r="${p.refs}"><input type="checkbox"><b>${p.value}</b><span>${p.refs.join(' ')}</span><i>${p.foot}</i></label>`).join('');
}).join('');
const svg = readFileSync(T + 'top.svg', 'utf8').replace(/^[\s\S]*?<svg/, '<svg').replace(/width="[\d.]+mm" height="[\d.]+mm"/, '').replaceAll('#F2EDA1', '#22384c').replaceAll('#D864FF', '#d9a441').replace('</svg>', '<g id="marks"></g></svg>');
writeFileSync(OUT + '3 soldering/where each part goes.html', `<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Where each part goes</title>
<style>body{margin:0;font:15px/1.45 "Segoe UI",sans-serif;color:#14202b;background:#fff}header{position:sticky;top:0;background:#fff;border-bottom:1px solid #c5ced6;padding:12px 16px}
header svg{display:block;width:100%;max-height:56vh}#now{font-weight:600;min-height:1.5em;margin:6px 0 0}main{padding:0 16px 40px;max-width:900px;margin:auto}h2{font-size:18px;margin:26px 0 4px}p{margin:0 0 8px}
label{display:grid;grid-template-columns:22px 170px 1fr 230px;gap:10px;padding:7px 4px;border-bottom:1px solid #e3e8ec;cursor:pointer}label:hover,label.on{background:#ffe9c2}i{font-style:normal;color:#52616e}label:has(:checked) b,label:has(:checked) span{text-decoration:line-through;color:#6b7a87}
@media(max-width:640px){label{grid-template-columns:22px 1fr}label span,label i{grid-column:2}}</style>
<header>${svg}<p id="now">Point at a part below to see where it goes. Tick it when it is soldered.</p></header><main>${rows}</main>
<script>const at=${JSON.stringify(Object.fromEntries(at))},M=document.getElementById('marks');
document.querySelectorAll('label').forEach((l,i)=>{const show=()=>{document.querySelector('.on')?.classList.remove('on');l.classList.add('on');const r=l.dataset.r.split(',');
M.innerHTML=r.map(n=>'<circle cx="'+at[n][0]+'" cy="'+at[n][1]+'" r="2.4" fill="#e8590c" fill-opacity=".45" stroke="#c2410c" stroke-width=".5"/><text x="'+at[n][0]+'" y="'+(at[n][1]-3)+'" font-size="3" font-weight="700" text-anchor="middle" fill="#9a3412" stroke="#fff" stroke-width=".7" paint-order="stroke">'+n+'</text>').join('');
document.getElementById('now').textContent=l.querySelector('b').textContent+': '+r.join(', ')};l.onmouseenter=l.onclick=show;const b=l.querySelector('input'),k='console-'+l.dataset.r;try{b.checked=localStorage[k]==='1';b.onchange=()=>localStorage[k]=b.checked?'1':'0'}catch{}});</script>`);
writeFileSync(OUT + 'READ ME FIRST.txt', `FATHOM CONSOLE BOARD

NOT READY TO ORDER YET
Nobody with board experience has checked the layout, and the battery plug, power
switch and screen have not been held against the drawing. See "Before ordering"
in hardware/README.md. Run  node hardware/package.mjs  after any
change to make this folder again.

1 board maker
  console-gerbers.zip   The board itself. This is the file you upload.
                        Options: 4 layers, 156 x 74 mm, 1.6 mm thick.
                        Layer order: F_Cu, Ground, Power, B_Cu.
  positions.csv         Only needed if they also solder the parts.
2 parts
  parts.csv             Everything to buy, with the size of each part.
                        The names are not exact order numbers for the small parts.
3 soldering
  where each part goes.html   Open it in a browser. Point at a part, see its place.
  circuit.pdf                 The full circuit, for finding faults.

TOOLS
  Soldering iron with a fine or knife tip and temperature control
  Thin solder (0.5 mm), flux, solder wick, tweezers, magnifier
  Multimeter
  Programmer for the flash chip that works at 3.3 V, never 5 V, for plug J1
  Hot air or a hot plate helps for the USB socket and the clock part

ALSO TO BUY
  8 ohm speaker with a JST PH plug
  One lithium cell with its own protection circuit and a JST PH plug
    (check + and - with a meter first; a swapped plug can damage the cell)
  USB-C cable

The hardest part is U1, with 144 legs only 0.5 mm apart. Practise on a cheap
kit first, or let the board maker solder the parts.
`);
console.log(steps.length, 'steps,', done.size, 'parts in', OUT);
