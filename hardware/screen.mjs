// Makes the footprint and a simple 3D shape of the screen module, turned on its side.
// Every position comes from Adafruit's own board file (github.com/adafruit/2.8-TFT-Breakout-PCB, v2): outline 81.28 x 62.48, plugs 76.2 apart.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
const D = 'hardware/console/fathom.pretty'; mkdirSync(D, { recursive: true });
const pad = (n, x, y, shape) => `\t(pad "${n}" thru_hole ${shape} (at ${x} ${y}) (size 1.7 1.7) (drill 1) (layers "*.Cu" "*.Mask"))`;
const line = (x0, y0, x1, y1, l, w) => `\t(fp_line (start ${x0} ${y0}) (end ${x1} ${y1}) (stroke (width ${w}) (type solid)) (layer "${l}"))`;
const box = (x0, y0, x1, y1, l, w) => [line(x0, y0, x1, y0, l, w), line(x1, y0, x1, y1, l, w), line(x1, y1, x0, y1, l, w), line(x0, y1, x0, y0, l, w)];
const text = (k, v, x, y, l, hide) => `\t(property "${k}" "${v}" (at ${x} ${y} 0) (layer "${l}") ${hide ? '(hide yes) ' : ''}(effects (font (size 1 1) (thickness 0.15))))`;
const rows = [];
for (let i = 0; i < 20; i++) { const y = +(24.13 - i * 2.54).toFixed(2); rows.push(pad(i + 1, 38.1, y, i ? 'circle' : 'rect')); rows.push(pad(i ? '' : 21, -38.1, y, i ? 'circle' : 'rect')); }
for (const x of [-38.1, 38.1]) { for (const y of [-28.575, 28.575]) rows.push(`\t(pad "" np_thru_hole circle (at ${x} ${y}) (size 2.7 2.7) (drill 2.7) (layers "*.Cu" "*.Mask"))`); rows.push(...box(x - 1.6, -25.8, x + 1.6, 25.8, 'F.CrtYd', 0.05), ...box(x - 1.35, -25.5, x + 1.35, 25.5, 'F.SilkS', 0.12)); }
rows.push(...box(-40.64, -31.24, 40.64, 31.24, 'F.Fab', 0.1));
writeFileSync(D + '/Adafruit_1770.kicad_mod', `(footprint "Adafruit_1770"\n\t(version 20241229)\n\t(generator "fathom")\n\t(layer "F.Cu")\n\t(descr "Adafruit 1770 screen module, landscape, 8-bit plug on the right")\n${text('Reference', 'REF**', 0, -28, 'F.SilkS', true)}\n${text('Value', 'Adafruit_1770', 0, 28, 'F.Fab')}\n\t(attr through_hole)\n${rows.join('\n')}\n\t(model "\${KIPRJMOD}/screen.wrl" (offset (xyz 0 0 0)) (scale (xyz 1 1 1)) (rotate (xyz 0 0 0)))\n)\n`);
// the shape: KiCad reads VRML in tenths of an inch
const U = 1 / 2.54, out = ['#VRML V2.0 utf8'], n = v => +(v * U).toFixed(4);
const block = (x0, y0, z0, x1, y1, z1, c, shine = 0.2) => out.push(`Transform { translation ${n((x0 + x1) / 2)} ${n((y0 + y1) / 2)} ${n((z0 + z1) / 2)} children Shape { appearance Appearance { material Material { diffuseColor ${c} specularColor .3 .3 .3 shininess ${shine} } } geometry Box { size ${n(x1 - x0)} ${n(y1 - y0)} ${n(z1 - z0)} } } }`);
const Z = 8.5; // height of the sockets
for (const x of [-38.1, 38.1]) block(x - 1.27, -25.4, 0, x + 1.27, 25.4, Z, '.05 .05 .06');
block(-40.64, -31.24, Z, 40.64, 31.24, Z + 1.6, '.03 .08 .13');
block(-31.5, -25, Z + 1.6, 38, 25, Z + 4.4, '.03 .03 .035'); // glass
const PIC = 'build/fit/title.rgb', W = 160, H = 120, w = 57.6, h = 43.2, cx = 2.54;
if (existsSync(PIC)) { // the game's own title picture, half size, as coloured squares
  const p = readFileSync(PIC), pt = [], ix = [], col = [], ci = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * 2 * 320 + x * 2) * 3, k = pt.length / 4 * 4, X = cx - w / 2 + x * w / W, Y = h / 2 - y * h / H, z = n(Z + 4.45); pt.push(`${n(X)} ${n(Y)} ${z}`, `${n(X)} ${n(Y - h / H)} ${z}`, `${n(X + w / W)} ${n(Y - h / H)} ${z}`, `${n(X + w / W)} ${n(Y)} ${z}`); ix.push(`${k},${k + 1},${k + 2},${k + 3},-1`); col.push([0, 1, 2].map(j => ((p[o + j] / 255) ** 1.7 * 0.8).toFixed(3)).join(' ')); ci.push(col.length - 1); }
  out.push(`Shape { appearance Appearance { material Material { ambientIntensity 0.4 specularColor 0 0 0 shininess 0 } } geometry IndexedFaceSet { solid FALSE colorPerVertex FALSE coord Coordinate { point [ ${pt.join(',')} ] } coordIndex [ ${ix.join(',')} ] color Color { color [ ${col.join(',')} ] } colorIndex [ ${ci.join(' ')} ] } }`);
}
writeFileSync('hardware/console/screen.wrl', out.join('\n') + '\n');
