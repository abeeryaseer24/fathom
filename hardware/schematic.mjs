// Writes the KiCad 10 schematic of the console board. Usage: node hardware/schematic.mjs [KiCad share folder]
// It overwrites the sheets, so change this file rather than the drawings.
// Symbols come from KiCad's own library, except the memory chip. Its legs follow the ISSI IS61WV25616 datasheet, rev. E (44-pin TSOP II).
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PINS } from './pins.mjs';
const LIB = (process.argv.slice(2).find(a => !a.startsWith('--')) || 'F:/KiCad/share/kicad') + '/symbols/', OUT = 'hardware/console/', NAME = 'console';
const id = s => { const h = createHash('sha1').update('fathom ' + s).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const r = v => +v.toFixed(3), grid = v => Math.round(v / 2.54) * 2.54, q = s => JSON.stringify(String(s));

// ---------------------------------------------------------------- symbols
const parse = t => { const st = []; let cur = [], m; const re = /\(|\)|"(?:\\.|[^"\\])*"|[^\s()]+/g; while ((m = re.exec(t))) { if (m[0] === '(') { st.push(cur); cur = []; } else if (m[0] === ')') { const c = cur; cur = st.pop(); cur.push(c); } else cur.push(m[0]); } return cur[0]; };
const cut = (t, i) => { let d = 0, s = false; for (let j = i; j < t.length; j++) { const c = t[j]; if (s) { if (c === '\\') j++; else if (c === '"') s = false; } else if (c === '"') s = true; else if (c === '(') d++; else if (c === ')' && !--d) return t.slice(i, j + 1); } };
const files = {}, used = new Map();
function symbol(full) {
  if (used.has(full)) return used.get(full);
  const [lib, name] = full.split(':');
  files[lib] ??= readFileSync(lib === 'fathom' ? OUT + 'fathom.kicad_sym' : `${LIB}${lib}.kicad_sym`, 'utf8').replace(/\r/g, '');
  const at = files[lib].indexOf(`(symbol "${name}"`); if (at < 0) throw new Error('no symbol ' + full);
  let text = cut(files[lib], at); const units = {}, base = /\(extends "([^"]+)"\)/.exec(text)?.[1];
  if (base) { // a derived part: the drawing and legs of its parent, with its own names
    const own = parse(text).filter(x => x[0] === 'property');
    text = cut(files[lib], files[lib].indexOf(`(symbol "${base}"`)).replaceAll(`(symbol "${base}`, `(symbol "${name}`);
    for (const p of own) text = text.replace(new RegExp(`(\\(property ${p[1]} )"(?:\\\\.|[^"\\\\])*"`), (_, a) => a + p[2]);
  }
  const tree = parse(text);
  for (const u of tree.filter(x => x[0] === 'symbol')) { const n = +u[1].replace(/"/g, '').split('_').at(-2); (units[n] ??= []).push(...u.filter(x => x[0] === 'pin').map(p => { const a = p.find(x => x[0] === 'at'), f = k => p.find(x => x[0] === k)[1].replace(/"/g, ''); return { x: +a[1], y: +a[2], a: +a[3] || 0, num: f('number'), name: f('name'), type: p[1] }; })); }
  const prop = k => tree.find(x => x[0] === 'property' && x[1] === `"${k}"`)?.[2].replace(/"/g, '') || '';
  const s = { full, text: text.replace(`(symbol "${name}"`, `(symbol "${full}"`), units, prop, power: tree.some(x => x[0] === 'power') };
  used.set(full, s); return s;
}
// the memory chip: 44 legs, left side top to bottom, then right side bottom to top
const L44 = 'A0 A1 A2 A3 A4 ~{CE} D0 D1 D2 D3 VDD GND D4 D5 D6 D7 ~{WE} A5 A6 A7 A8 A9'.split(' '), R44 = 'A17 A16 A15 ~{OE} ~{UB} ~{LB} D15 D14 D13 D12 GND VDD D11 D10 D9 D8 NC A14 A13 A12 A11 A10'.split(' ');
// the screen module's 20-leg plug, first to last, from Adafruit's own board file
const SCREEN = [['GND', 'GND'], ['VIN', 'VSW'], ['CS', 'LCD_CS_N'], ['C/D', 'LCD_DC'], ['WR', 'LCD_WR_N'], ['RD', 'LCD_RD_N'], ['RST', 'LCD_RST_N'], ['LITE', 'LCD_BACKLIGHT'], ['X+', ''], ['Y+', ''], ['X-', ''], ['Y-', ''], ...Array.from({ length: 8 }, (_, i) => ['D' + i, 'LCD_D' + i])];
const legs = [...L44.map((n, i) => [n, i + 1]), ...R44.map((n, i) => [n, 44 - i])];
{
  const pin = (type, x, y, a, name, num) => `\t\t\t(pin ${type} line (at ${x} ${y} ${a}) (length 2.54) (name ${q(name)} (effects (font (size 1.27 1.27)))) (number ${q(num)} (effects (font (size 1.27 1.27)))))`, rows = [];
  legs.forEach(([n, num]) => {
    const k = +n.replace(/\D/g, '');
    if (/^A\d/.test(n)) rows.push(pin('input', -15.24, 27.94 - k * 2.54, 0, n, num));
    else if (/^D\d/.test(n)) rows.push(pin('bidirectional', 15.24, 27.94 - k * 2.54, 180, n, num));
    else if (n[0] === '~') rows.push(pin('input', -15.24, -20.32 - ['~{CE}', '~{OE}', '~{WE}', '~{LB}', '~{UB}'].indexOf(n) * 2.54, 0, n, num));
    else if (n === 'NC') rows.push(pin('no_connect', 15.24, -30.48, 180, n, num));
    else rows.push(pin('power_in', num < 23 ? -2.54 : 2.54, n === 'VDD' ? 33.02 : -35.56, n === 'VDD' ? 270 : 90, n, num));
  });
  const p = (k, v, y, hide) => `\t\t(property ${q(k)} ${q(v)} (at 0 ${y} 0) ${hide ? '(hide yes) ' : ''}(effects (font (size 1.27 1.27))))`;
  const scr = SCREEN.map(([n], i) => pin(n === 'GND' || n === 'VIN' ? 'power_in' : 'passive', -12.7, 25.4 - i * 2.54, 0, n, i + 1)).concat(pin('power_in', -12.7, -30.48, 0, 'GND', 21));
  writeFileSync(OUT + 'fathom.kicad_sym', `(kicad_symbol_lib\n\t(version 20241209)\n\t(generator "fathom")\n\t(symbol "IS61WV25616BLL-10TLI"\n\t\t(exclude_from_sim no)\n\t\t(in_bom yes)\n\t\t(on_board yes)\n${p('Reference', 'U', 35)}\n${p('Value', 'IS61WV25616BLL-10TLI', -38)}\n${p('Footprint', 'Package_SO:TSOP-II-44_10.16x18.41mm_P0.8mm', 0, 1)}\n${p('Datasheet', 'https://www.issi.com', 0, 1)}\n${p('Description', '256K x 16 static RAM, 10 ns, 3.3 V, TSOP-II-44', 0, 1)}\n\t\t(symbol "IS61WV25616BLL-10TLI_0_1"\n\t\t\t(rectangle (start -12.7 30.48) (end 12.7 -33.02) (stroke (width 0.254) (type default)) (fill (type background)))\n\t\t)\n\t\t(symbol "IS61WV25616BLL-10TLI_1_1"\n${rows.join('\n')}\n\t\t)\n\t)\n\t(symbol "Adafruit_1770"\n\t\t(exclude_from_sim no)\n\t\t(in_bom yes)\n\t\t(on_board yes)\n${p('Reference', 'DS', 29)}\n${p('Value', 'Adafruit 1770', -34)}\n${p('Footprint', 'fathom:Adafruit_1770', 0, 1)}\n${p('Datasheet', 'https://learn.adafruit.com/adafruit-2-8-and-3-2-color-tft-touchscreen-breakout-v2', 0, 1)}\n${p('Description', '2.8 inch 320x240 screen on a carrier, ILI9341, 8-bit parallel header', 0, 1)}\n\t\t(symbol "Adafruit_1770_0_1"\n\t\t\t(rectangle (start -10.16 27.94) (end 12.7 -33.02) (stroke (width 0.254) (type default)) (fill (type background)))\n\t\t)\n\t\t(symbol "Adafruit_1770_1_1"\n${scr.join('\n')}\n\t\t)\n\t)\n)\n`);
}

// ---------------------------------------------------------------- drawing
const root = id('root'), count = {};
class Sheet {
  constructor(file, title, page, paper = 'A3') { Object.assign(this, { file, title, page, paper, body: [], uuid: id('sheet ' + file), n: 0 }); this.path = file === NAME ? `/${root}` : `/${root}/${this.uuid}`; }
  key() { return id(this.file + ' ' + this.n++); }
  wire(x0, y0, x1, y1) { this.body.push(`\t(wire (pts (xy ${r(x0)} ${r(y0)}) (xy ${r(x1)} ${r(y1)})) (stroke (width 0) (type default)) (uuid "${this.key()}"))`); }
  label(net, x, y, a, shape = 'bidirectional') { this.body.push(`\t(global_label ${q(net)} (shape ${shape}) (at ${r(x)} ${r(y)} ${a}) (effects (font (size 1.27 1.27)) (justify ${a === 180 || a === 270 ? 'right' : 'left'})) (uuid "${this.key()}"))`); }
  text(s, x, y, size = 1.8, bold) { this.body.push(`\t(text ${q(s)} (exclude_from_sim no) (at ${r(x)} ${r(y)} 0) (effects (font (size ${size} ${size})${bold ? ' (bold yes)' : ''}) (justify left top)) (uuid "${this.key()}"))`); }
  box(x, y, w, h) { this.body.push(`\t(rectangle (start ${r(x)} ${r(y)}) (end ${r(x + w)} ${r(y + h)}) (stroke (width 0.2) (type dash)) (fill (type none)) (uuid "${this.key()}"))`); }
  none(x, y) { this.body.push(`\t(no_connect (at ${r(x)} ${r(y)}) (uuid "${this.key()}"))`); }
  /// Put a part down. `nets` maps a leg number to a net name, '' for deliberately unused.
  part(full, ref, x, y, { value, foot, unit = 1, rot = 0, nets = {}, stub = 2.54, note, side } = {}) {
    x = grid(x); y = grid(y);
    const s = symbol(full), pins = [...(s.units[0] || []), ...(s.units[unit] || [])], power = s.power;
    if (power) { count[ref] = (count[ref] || 0) + 1; ref += String(count[ref]).padStart(3, '0'); }
    const turn = (px, py) => { const t = rot * Math.PI / 180, c = Math.round(Math.cos(t)), n = Math.round(Math.sin(t)); return [x + px * c - py * n, y - (px * n + py * c)]; };
    const ys = pins.map(p => -p.y), big = pins.length > 3 && !full.startsWith('Connector'), conn = full.startsWith('Connector'), fet = full.startsWith('Transistor'), edge = x + Math.min(...pins.map(p => p.x)) + (full === hx ? 3.8 : 2.5), away = { 0: 0, 90: -1, 270: 1, 180: 0 }[rot] * (full === 'power:GND' ? -1 : 1), top = y + Math.min(...ys), bottom = y + Math.max(...ys);
    const down = (full === 'power:GND') !== (rot === 180), at = power ? [[x, y], away ? [x + away * 5.6, y] : [x, y + (down ? 3.9 : -3.6)]] : fet ? [[x + 5, y - 1.3], [x + 5, y + 1.3]] : side ? [[x + 2.2, y - 1.1], [x + 2.2, y + 1.3]] : big ? [[edge, top - (full.startsWith('Reg') ? 6 : 2.2)], [edge, top - (full.startsWith('Reg') ? 3.8 : 0)]] : conn ? [[x, top - 5.5], [x, bottom + 5.5]] : [[x, y - 4], [x, y + 4]];
    const P = (k, v, px, py, hide) => `\t\t(property ${q(k)} ${q(v)} (at ${r(px)} ${r(py)} ${rot % 180}) ${hide ? '(hide yes) ' : ''}(effects (font (size 1.27 1.27))${side || fet ? ' (justify left)' : big && !power ? ' (justify right)' : ''}))`;
    this.body.push(`\t(symbol (lib_id ${q(full)}) (at ${r(x)} ${r(y)} ${rot}) (unit ${unit}) (exclude_from_sim no) (in_bom ${power || full.startsWith('Mechanical') ? 'no' : 'yes'}) (on_board yes) (dnp no) (uuid "${id(this.file + ref + unit)}")\n${P('Reference', ref, ...at[0], power)}\n${P('Value', value || s.prop('Value'), ...at[1], full === 'power:PWR_FLAG')}\n${P('Footprint', foot ?? s.prop('Footprint'), x, y, true)}\n${P('Datasheet', s.prop('Datasheet'), x, y, true)}\n${P('Description', note || s.prop('Description'), x, y, true)}\n${pins.map(p => `\t\t(pin ${q(p.num)} (uuid "${id(this.file + ref + unit + 'p' + p.num)}"))`).join('\n')}\n\t\t(instances (project "${NAME}" (path "${this.path}" (reference ${q(ref)}) (unit ${unit})))))`);
    if (power) return;
    const seen = new Set();
    for (const p of pins) {
      const [px, py] = turn(p.x, p.y), k = `${r(px)} ${r(py)}`, a = (p.a + rot) % 360, net = nets[p.num];
      if (p.type === 'no_connect') continue;
      if (seen.has(k)) continue;
      if (net === undefined) { if (pins.some(o => o.x === p.x && o.y === p.y && nets[o.num] !== undefined)) continue; throw new Error(`${ref} leg ${p.num} (${p.name}) has no net`); }
      seen.add(k);
      if (net === '') { this.none(px, py); continue; }
      const [dx, dy] = { 0: [-1, 0], 180: [1, 0], 90: [0, 1], 270: [0, -1] }[a], far = big && net === '+1V2' ? 7.62 : stub, ex = px + dx * far, ey = py + dy * far;
      if (stub) this.wire(px, py, ex, ey);
      this.end(net, ex, ey, { 0: 180, 180: 0, 90: 270, 270: 90 }[a]);
    }
  }
  end(net, x, y, a) { const S = { '+3V3': 'power:+3V3', '+1V2': 'power:+1V2', GND: 'power:GND', '+BATT': 'power:+BATT' }[net]; if (S) this.part(S, '#PWR', x, y, { rot: net === 'GND' ? { 270: 0, 180: 270, 0: 90, 90: 180 }[a] : { 90: 0, 180: 90, 0: 270, 270: 180 }[a] }); else this.label(net, x, y, a); }
  two(kind, ref, value, foot, x, y, up, down, note) { this.part(kind, ref, x, y, { value, foot, nets: { 1: up, 2: down }, side: true, note }); }
  save(extra = '') {
    const names = [...new Set([...this.body.join('\n').matchAll(/\(lib_id "([^"]+)"\)/g)].map(m => m[1]))];
    writeFileSync(`${OUT}${this.file}.kicad_sch`, `(kicad_sch\n\t(version 20250610)\n\t(generator "eeschema")\n\t(generator_version "9.99")\n\t(uuid "${this.file === NAME ? root : id('file ' + this.file)}")\n\t(paper "${this.paper}")\n\t(title_block (title ${q(this.title)}) (date "2026-12-27") (rev "0.1") (company "Fathom") (comment 1 "Draft. Not reviewed for manufacture."))\n\t(lib_symbols\n${names.map(n => '\t\t' + symbol(n).text).join('\n')}\n\t)\n${this.body.join('\n')}\n${extra}\t(embedded_fonts no)\n)\n`);
  }
}
const hx = 'FPGA_Lattice:ICE40HX4K-TQ144', R = ['Device:R_Small', 'Resistor_SMD:R_0805_2012Metric_Pad1.20x1.40mm_HandSolder'], C = ['Device:C_Small', 'Capacitor_SMD:C_0805_2012Metric_Pad1.18x1.45mm_HandSolder'];

const flag = (S, x, y, net) => { x = grid(x); y = grid(y); S.part('power:PWR_FLAG', '#FLG', x, y); S.wire(x, y, x, y + 5.08); S.end(net, x, y + 5.08, 270); };

// ---------------------------------------------------------------- 1. the FPGA
const F = new Sheet('fpga', 'FPGA: holds the Plumb processor', 2, 'A2'), io = u => Object.fromEntries(symbol(hx).units[u].map(p => [p.num, PINS.get(+p.num) ?? (/^VCC/.test(p.name) ? '+3V3' : p.name.startsWith('GND') ? 'GND' : '')]));
const u5 = Object.fromEntries(symbol(hx).units[5].map(p => [p.num, { CDONE: 'FPGA_DONE', '~{CRESET}': 'FPGA_RESET_N', VCC: '+1V2', GND: 'GND', VCC_SPI: '+3V3', VPP_2V5: '+3V3', VPP_FAST: '', VCCPLL0: 'VCCPLL', VCCPLL1: 'VCCPLL', GNDPLL0: 'GNDPLL', GNDPLL1: 'GNDPLL' }[p.name] ?? PINS.get(+p.num) ?? '']));
[[1, 90, 95, 'Top side'], [2, 205, 95, 'Right side'], [3, 90, 235, 'Bottom side, with the clock'], [4, 205, 235, 'Left side']].forEach(([u, x, y, s]) => { F.text(s, x - 40, y - 62, 2, true); F.part(hx, 'U1', x, y, { unit: u, nets: io(u) }); });
F.text('Power, and start-up from the flash chip', 300, 33, 2, true); F.part(hx, 'U1', 345, 95, { unit: 5, nets: u5 });
F.text('The flash chip keeps the circuit. At power-on the FPGA reads it and becomes Plumb.', 440, 33, 2, true);
F.part('Memory_Flash:W25Q32JVSS', 'U2', 490, 75, { nets: { 1: 'FLASH_CS_N', 2: 'FLASH_MISO', 3: 'FLASH_WP_N', 4: 'GND', 5: 'FLASH_MOSI', 6: 'FLASH_SCK', 7: 'FLASH_HOLD_N', 8: '+3V3' } });
['FLASH_CS_N', 'FLASH_SCK', 'FLASH_WP_N', 'FLASH_HOLD_N', 'FPGA_RESET_N', 'FPGA_DONE'].forEach((n, i) => F.two(R[0], 'R' + (i + 1), '10k', R[1], 440 + i * 20, 125, '+3V3', n, 'Holds the line at 1 until something pulls it down'));
F.text('Programming plug: an external programmer writes the flash while RESET is held at 0.', 440, 158, 1.8, true);
F.part('Connector_Generic:Conn_01x08', 'J1', 490, 185, { value: 'PROGRAM', foot: 'Connector_PinHeader_2.54mm:PinHeader_1x08_P2.54mm_Vertical', nets: { 1: '+3V3', 2: 'GND', 3: 'FLASH_CS_N', 4: 'FLASH_SCK', 5: 'FLASH_MOSI', 6: 'FLASH_MISO', 7: 'FPGA_RESET_N', 8: 'FPGA_DONE' } });
F.text('25 MHz clock. The PLL inside the FPGA makes the other speeds from it.', 300, 215, 1.8, true);
F.part('Oscillator:ASE-xxxMHz', 'Y1', 345, 245, { value: '25 MHz', foot: 'Oscillator:Oscillator_SMD_Abracon_ASE-4Pin_3.2x2.5mm_HandSoldering', nets: { 1: '+3V3', 2: 'GND', 3: 'CLK_25M', 4: '+3V3' } });
F.text('PLL supply filter. GNDPLL joins only these capacitors, not the board ground.\\nCheck against the current Lattice checklist (TN1252) before layout.'.replace('\\n', '\n'), 440, 222, 1.8, true);
F.two(R[0], 'R7', '100', R[1], 450, 250, '+1V2', 'VCCPLL'); F.two(C[0], 'C1', '10u', C[1], 480, 250, 'VCCPLL', 'GNDPLL'); F.two(C[0], 'C2', '100n', C[1], 510, 250, 'VCCPLL', 'GNDPLL');
flag(F, 540, 245, 'VCCPLL'); flag(F, 560, 245, 'GNDPLL');
F.text('Small capacitors, one beside each supply leg', 300, 292, 1.8, true);
let c = 3; const caps = (S, n, x, y, net, v = '100n') => { for (let i = 0; i < n; i++) S.two(C[0], 'C' + c++, v, C[1], x + i * 13, y, net, 'GND'); };
caps(F, 4, 305, 315, '+1V2'); caps(F, 11, 372, 315, '+3V3'); caps(F, 1, 305, 350, '+1V2', '10u'); caps(F, 1, 372, 350, '+3V3', '10u');
F.two(R[0], 'R8', '1k', R[1], 445, 350, 'LED_RUN', 'LED_RUN_A'); F.part('Device:LED_Small', 'D1', 480, 350, { value: 'RUN, green', foot: 'LED_SMD:LED_0805_2012Metric_Pad1.15x1.40mm_HandSolder', nets: { 1: 'GND', 2: 'LED_RUN_A' } });
F.save();

// ---------------------------------------------------------------- 2. memory
const Mm = new Sheet('memory', 'Memory: 1 MB, one 32-bit word at a time', 3);
Mm.text('Two chips side by side share one address, so every read gives a whole 32-bit word in 10 ns.\nProgram, data and both screen pages all live here.', 25, 22, 2.2, true);
[[0, 'U3', 95, 'Low half: bits 0 to 15'], [16, 'U4', 230, 'High half: bits 16 to 31']].forEach(([b, ref, x, s], k) => {
  Mm.text(s, x - 25, 48, 2, true);
  Mm.part('fathom:IS61WV25616BLL-10TLI', ref, x, 105, { nets: Object.fromEntries(legs.map(([n, num]) => [num, /^A/.test(n) ? 'MEM_' + n : /^D\d/.test(n) ? 'MEM_D' + (b + +n.slice(1)) : { '~{CE}': 'MEM_CE_N', '~{OE}': 'MEM_OE_N', '~{WE}': 'MEM_WE_N', '~{LB}': 'MEM_BE_N' + 2 * k, '~{UB}': 'MEM_BE_N' + (2 * k + 1), VDD: '+3V3', GND: 'GND' }[n] ?? ''])) });
});
Mm.text('Kept off until the FPGA is ready', 320, 48, 1.8, true); Mm.two(R[0], 'R9', '10k', R[1], 335, 70, '+3V3', 'MEM_CE_N');
Mm.text('Capacitors beside the supply legs', 320, 100, 1.8, true); caps(Mm, 4, 325, 125, '+3V3'); caps(Mm, 1, 325, 160, '+3V3', '10u');
Mm.save();

// ---------------------------------------------------------------- 3. the screen
const Sc = new Sheet('screen', 'Screen and spare connections', 4);
Sc.text('Screen: a ready-made 2.8 inch module, 320 x 240, with 8 data wires. It plugs in over the chips.\nThe serial way is rated for only 8 pictures a second at this size. Eight wires allow up to 98.\nIt has its own 3.3 V supply and level shifters, so it is fed straight from the switched battery line.', 25, 22, 2.2, true);
Sc.part('fathom:Adafruit_1770', 'DS1', 100, 95, { nets: { ...Object.fromEntries(SCREEN.map(([, n], i) => [i + 1, n])), 21: 'GND' } });
Sc.text('Holds the screen in reset until the FPGA is ready', 165, 55, 1.8, true); Sc.two(R[0], 'R10', '10k', R[1], 185, 85, 'LCD_RST_N', 'GND');
Sc.two(C[0], 'C25', '10u', C[1], 215, 85, 'VSW', 'GND');
Sc.text('Serial port for messages', 25, 165, 1.8, true); Sc.part('Connector_Generic:Conn_01x03', 'J3', 70, 190, { value: 'SERIAL', foot: 'Connector_PinHeader_2.54mm:PinHeader_1x03_P2.54mm_Vertical', nets: { 1: 'GND', 2: 'UART_TX', 3: 'UART_RX' } });
Sc.text('Spare FPGA legs for later ideas', 140, 165, 1.8, true); Sc.part('Connector_Generic:Conn_01x10', 'J4', 190, 200, { value: 'EXTRA', foot: 'Connector_PinHeader_2.54mm:PinHeader_1x10_P2.54mm_Vertical', nets: { 1: '+3V3', 2: 'GND', ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i + 3, 'EXTRA' + i])) } });
Sc.save();

// ---------------------------------------------------------------- 4. buttons and speaker
const Bt = new Sheet('controls', 'Buttons and speaker', 5);
Bt.text('Buttons: the resistor holds each wire at 3.3 V, so the FPGA reads 1. Pressing joins the wire to ground, so it reads 0.\nWhile pressed, 3.3 V / 10k = 0.33 mA flows.', 25, 22, 2.2, true);
['LEFT', 'RIGHT', 'UP', 'DOWN', 'A', 'B', 'START'].forEach((n, i) => {
  const x = 45 + (i % 4) * 90, y = 65 + Math.floor(i / 4) * 45;
  Bt.two(R[0], 'R' + (20 + i), '10k', R[1], x, y, '+3V3', 'BTN_' + n); Bt.part('Switch:SW_Push', 'SW' + (i + 1), x + 38, y, { value: n, foot: 'Button_Switch_SMD:SW_SPST_PTS645Sx43SMTR92', nets: { 1: 'BTN_' + n, 2: 'GND' } });
});
Bt.text('Speaker: the FPGA sends fast pulses. R27, R28 and C26 smooth them and make them small, then the amplifier drives the speaker.\nR29 keeps the amplifier silent until the FPGA is ready.', 25, 155, 2.2, true);
Bt.two(R[0], 'R27', '10k', R[1], 45, 200, 'AUDIO_PWM', 'AUDIO_LOW'); Bt.two(R[0], 'R28', '1k', R[1], 75, 200, 'AUDIO_LOW', 'GND'); Bt.two(C[0], 'C26', '10n', C[1], 105, 200, 'AUDIO_LOW', 'GND');
Bt.two(C[0], 'C27', '100n', C[1], 135, 200, 'AUDIO_LOW', 'AMP_IN_P'); Bt.two(C[0], 'C28', '100n', C[1], 165, 200, 'AMP_IN_N', 'GND'); Bt.two(R[0], 'R29', '100k', R[1], 195, 200, 'AUDIO_ON', 'GND');
Bt.part('Amplifier_Audio:PAM8302AAD', 'U8', 255, 200, { foot: 'Package_SO:SOIC-8_3.9x4.9mm_P1.27mm', nets: { 1: 'AUDIO_ON', 2: '', 3: 'AMP_IN_P', 4: 'AMP_IN_N', 5: 'SPK_P', 6: 'VSW', 7: 'GND', 8: 'SPK_N' } });
Bt.part('Connector_Generic:Conn_01x02', 'J7', 330, 200, { value: 'SPEAKER 8 ohm', foot: 'Connector_JST:JST_PH_S2B-PH-K_1x02_P2.00mm_Horizontal', nets: { 1: 'SPK_P', 2: 'SPK_N' } });
Bt.two(C[0], 'C29', '1u', C[1], 285, 240, 'VSW', 'GND'); Bt.two(C[0], 'C30', '10u', C[1], 310, 240, 'VSW', 'GND');
Bt.save();

// ---------------------------------------------------------------- 5. power
const Pw = new Sheet('power', 'Power: USB-C, battery and supplies', 6), SOT = 'Package_TO_SOT_SMD:SOT-23';
Pw.text('1. USB-C gives 5 V. The two 5.1k resistors ask the charger for it. The fuse resets itself.', 25, 20, 2, true);
Pw.part('Connector:USB_C_Receptacle_USB2.0_16P', 'J5', 50, 70, { value: 'USB-C', foot: 'Connector_USB:USB_C_Receptacle_GCT_USB4105-xx-A_16P_TopMnt_Horizontal', nets: { A1: 'GND', A12: 'GND', B1: 'GND', B12: 'GND', A4: 'VBUS_IN', A9: 'VBUS_IN', B4: 'VBUS_IN', B9: 'VBUS_IN', A5: 'CC1', B5: 'CC2', A6: '', A7: '', A8: '', B6: '', B7: '', B8: '', SH: 'GND' } });
Pw.two(R[0], 'R13', '5.1k', R[1], 100, 60, 'CC1', 'GND'); Pw.two(R[0], 'R14', '5.1k', R[1], 125, 60, 'CC2', 'GND'); Pw.two('Device:Polyfuse_Small', 'F1', '750 mA', 'Fuse:Fuse_1206_3216Metric', 150, 60, 'VBUS_IN', 'VBUS'); Pw.two(C[0], 'C31', '4.7u', C[1], 175, 60, 'VBUS', 'GND');
Pw.text('2. Charger for one lithium cell. 3.3k sets about 300 mA. The red light is on while charging.', 215, 20, 2, true);
Pw.part('Battery_Management:MCP73831-2-OT', 'U5', 250, 65, { nets: { 1: 'CHARGING_N', 2: 'GND', 3: 'VBAT', 4: 'VBUS', 5: 'CHARGE_SET' } });
Pw.two(R[0], 'R15', '3.3k', R[1], 295, 60, 'CHARGE_SET', 'GND'); Pw.two(C[0], 'C32', '4.7u', C[1], 315, 60, 'VBAT', 'GND'); Pw.two(R[0], 'R16', '1k', R[1], 335, 60, 'VBUS', 'CHARGE_LED');
Pw.part('Device:LED_Small', 'D3', 375, 60, { value: 'CHARGE, red', foot: 'LED_SMD:LED_0805_2012Metric_Pad1.15x1.40mm_HandSolder', nets: { 1: 'CHARGING_N', 2: 'CHARGE_LED' } });
Pw.text('3. With USB in, D2 feeds the board and Q1 cuts the battery off,\nso the battery only charges. With USB out, Q1 joins the battery.', 25, 112, 2, true);
Pw.part('Connector_Generic:Conn_01x02', 'J6', 50, 150, { value: 'BATTERY, check + and -', foot: 'Connector_JST:JST_PH_S2B-PH-K_1x02_P2.00mm_Horizontal', nets: { 1: 'VBAT', 2: 'GND' } });
Pw.part('Device:D_Schottky_Small', 'D2', 93, 150, { value: 'B5819W', foot: 'Diode_SMD:D_SOD-123', nets: { 1: 'VSYS', 2: 'VBUS' } }); Pw.part('Transistor_FET:AO3401A', 'Q1', 130, 150, { nets: { 1: 'VBUS', 2: 'VSYS', 3: 'VBAT' } }); Pw.two(R[0], 'R17', '4.7k', R[1], 160, 150, 'VBUS', 'GND'); Pw.two(C[0], 'C33', '22u', C[1], 180, 150, 'VSYS', 'GND');
Pw.text('4. On and off. The switch only pulls the gate of Q2 down, so almost no current goes through it.', 215, 112, 2, true);
Pw.part('Switch:SW_SPDT', 'SW8', 245, 150, { value: 'POWER', foot: 'Button_Switch_SMD:SW_SPDT_PCM12', nets: { 1: 'GND', 2: 'POWER_SW', 3: '' } });
Pw.two(R[0], 'R18', '1k', R[1], 280, 150, 'POWER_GATE', 'POWER_SW'); Pw.two(R[0], 'R19', '100k', R[1], 300, 150, 'VSYS', 'POWER_GATE'); Pw.two(C[0], 'C34', '100n', C[1], 320, 150, 'VSYS', 'POWER_GATE'); Pw.part('Transistor_FET:AO3401A', 'Q2', 355, 150, { nets: { 1: 'POWER_GATE', 2: 'VSYS', 3: 'VSW' } });
Pw.text('5. The two supplies. 1.2 V starts at once. R30 and C37 hold 3.3 V back for a few thousandths of a second, because the FPGA wants 1.2 V first.', 25, 195, 2, true);
Pw.part('Regulator_Linear:AP2112K-1.2', 'U6', 70, 235, { nets: { 1: 'VSW', 2: 'GND', 3: 'VSW', 5: '+1V2' } }); Pw.two(C[0], 'C35', '1u', C[1], 110, 235, 'VSW', 'GND'); Pw.two(C[0], 'C36', '10u', C[1], 130, 235, '+1V2', 'GND');
Pw.part('Regulator_Linear:AP2112K-3.3', 'U7', 200, 235, { nets: { 1: 'VSW', 2: 'GND', 3: 'START_3V3', 5: '+3V3' } }); Pw.two(R[0], 'R30', '100k', R[1], 160, 235, 'VSW', 'START_3V3'); Pw.two(C[0], 'C37', '100n', C[1], 240, 235, 'START_3V3', 'GND'); Pw.two(C[0], 'C38', '1u', C[1], 260, 235, 'VSW', 'GND'); Pw.two(C[0], 'C39', '10u', C[1], 280, 235, '+3V3', 'GND');
['VBUS', 'VSYS', 'VSW', 'GND'].forEach((n, i) => flag(Pw, 25 + i * 15, 262, n));
Pw.save();

// ---------------------------------------------------------------- the first page
const top = new Sheet(NAME, 'Fathom console: a handheld that runs our own processor', 1, 'A4');
top.text('Fathom console', 20, 20, 5, true); top.text('The computer from the web page, as a real board. Each box is one sheet: double-click to open it.', 20, 31, 2);
const kids = [[F, 25, 50, 'FPGA'], [Mm, 110, 50, 'Memory'], [Sc, 195, 50, 'Screen'], [Bt, 67, 110, 'Buttons and speaker'], [Pw, 152, 110, 'Power']];
for (const [s, x, y, n] of kids) top.body.push(`\t(sheet (at ${x} ${y}) (size 65 35) (exclude_from_sim no) (in_bom yes) (on_board yes) (dnp no) (stroke (width 0.2) (type solid)) (fill (color 0 0 0 0)) (uuid "${s.uuid}")\n\t\t(property "Sheetname" ${q(n)} (at ${x} ${y - 1.5} 0) (effects (font (size 2 2)) (justify left bottom)))\n\t\t(property "Sheetfile" "${s.file}.kicad_sch" (at ${x} ${y + 36.5} 0) (effects (font (size 1.27 1.27)) (justify left top)))\n\t\t(instances (project "${NAME}" (path "/${root}" (page "${s.page}")))))`);
['H1', 'H2', 'H3', 'H4'].forEach((h, i) => top.part('Mechanical:MountingHole', h, 30 + i * 25, 170, { value: 'M3', foot: 'MountingHole:MountingHole_3.2mm_M3' }));
top.save('\t(sheet_instances (path "/" (page "1")))\n');
writeFileSync(`${OUT}${NAME}.kicad_pro`, JSON.stringify({ meta: { filename: NAME + '.kicad_pro', version: 3 }, schematic: {}, net_settings: { version: 4, meta: { version: 4 }, classes: [{ name: 'Default', clearance: 0.15, track_width: 0.15, via_diameter: 0.6, via_drill: 0.3, microvia_diameter: 0.3, microvia_drill: 0.1, diff_pair_gap: 0.25, diff_pair_width: 0.2, diff_pair_via_gap: 0.25, wire_width: 6, bus_width: 12, line_style: 0, pcb_color: 'rgba(0, 0, 0, 0.000)', schematic_color: 'rgba(0, 0, 0, 0.000)', priority: 2147483647 }] },
  board: { design_settings: { meta: { version: 2 }, rules: { min_clearance: 0.15, min_track_width: 0.15, min_via_diameter: 0.6, min_through_hole_diameter: 0.3, min_via_annular_width: 0.15, min_hole_clearance: 0.25, min_hole_to_hole: 0.25, min_copper_edge_clearance: 0.4, min_text_height: 0.7, min_text_thickness: 0.1, min_silk_clearance: 0 } } }, sheets: [[root, 'Root'], ...kids.map(([s, , , n]) => [s.uuid, n])] }, null, 2) + '\n');
writeFileSync(`${OUT}${NAME}.kicad_dru`, `(version 1)\n# The USB socket's own pads sit 0.17 mm from its locating pegs. That is the maker's pattern.\n(rule "USB socket pegs"\n  (condition "A.memberOfFootprint('J5') && B.memberOfFootprint('J5')")\n  (constraint hole_clearance (min 0.17mm)))\n`);
writeFileSync(`${OUT}sym-lib-table`, '(sym_lib_table\n  (version 7)\n  (lib (name "fathom")(type "KiCad")(uri "${KIPRJMOD}/fathom.kicad_sym")(options "")(descr "Parts KiCad does not have"))\n)\n');
writeFileSync(`${OUT}fp-lib-table`, '(fp_lib_table\n  (version 7)\n  (lib (name "fathom")(type "KiCad")(uri "${KIPRJMOD}/fathom.pretty")(options "")(descr "Parts KiCad does not have"))\n)\n');
console.log('written', used.size, 'kinds of part');
