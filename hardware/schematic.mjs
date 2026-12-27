// Writes the KiCad 10 schematic of the console board. Usage: node hardware/schematic.mjs [KiCad share folder]
// The sheets controls and power are drawn by hand: they are written once and never overwritten (--reset-yours starts them again).
// Symbols come from KiCad's own library, except the memory chip. Its legs follow the ISSI IS61LV25616 datasheet (44-pin TSOP II);
// confirm them against the IS61WV25616 datasheet before ordering a board.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
  writeFileSync(OUT + 'fathom.kicad_sym', `(kicad_symbol_lib\n\t(version 20241209)\n\t(generator "fathom")\n\t(symbol "IS61WV25616BLL-10TLI"\n\t\t(exclude_from_sim no)\n\t\t(in_bom yes)\n\t\t(on_board yes)\n${p('Reference', 'U', 35)}\n${p('Value', 'IS61WV25616BLL-10TLI', -38)}\n${p('Footprint', 'Package_SO:TSOP-II-44_10.16x18.41mm_P0.8mm', 0, 1)}\n${p('Datasheet', 'https://www.issi.com', 0, 1)}\n${p('Description', '256K x 16 static RAM, 10 ns, 3.3 V, TSOP-II-44', 0, 1)}\n\t\t(symbol "IS61WV25616BLL-10TLI_0_1"\n\t\t\t(rectangle (start -12.7 30.48) (end 12.7 -33.02) (stroke (width 0.254) (type default)) (fill (type background)))\n\t\t)\n\t\t(symbol "IS61WV25616BLL-10TLI_1_1"\n${rows.join('\n')}\n\t\t)\n\t)\n)\n`);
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
    const down = (full === 'power:GND') !== (rot === 180), at = power ? [[x, y], away ? [x + away * 5.6, y] : [x, y + (down ? 3.9 : -3.6)]] : fet ? [[x + 5, y - 1.3], [x + 5, y + 1.3]] : side ? [[x + 2.2, y - 1.1], [x + 2.2, y + 1.3]] : big ? [[edge, top - 2.2], [edge, top]] : conn ? [[x, top - 5.5], [x, bottom + 5.5]] : [[x, y - 4], [x, y + 4]];
    const P = (k, v, px, py, hide) => `\t\t(property ${q(k)} ${q(v)} (at ${r(px)} ${r(py)} ${rot % 180}) ${hide ? '(hide yes) ' : ''}(effects (font (size 1.27 1.27))${side || fet ? ' (justify left)' : big && !power ? ' (justify right)' : ''}))`;
    this.body.push(`\t(symbol (lib_id ${q(full)}) (at ${r(x)} ${r(y)} ${rot}) (unit ${unit}) (exclude_from_sim no) (in_bom ${power ? 'no' : 'yes'}) (on_board yes) (dnp no) (uuid "${id(this.file + ref + unit)}")\n${P('Reference', ref, ...at[0], power)}\n${P('Value', value || s.prop('Value'), ...at[1], full === 'power:PWR_FLAG')}\n${P('Footprint', foot ?? s.prop('Footprint'), x, y, true)}\n${P('Datasheet', s.prop('Datasheet'), x, y, true)}\n${P('Description', note || s.prop('Description'), x, y, true)}\n${pins.map(p => `\t\t(pin ${q(p.num)} (uuid "${id(this.file + ref + unit + 'p' + p.num)}"))`).join('\n')}\n\t\t(instances (project "${NAME}" (path "${this.path}" (reference ${q(ref)}) (unit ${unit})))))`);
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
  save(extra = '', keep = false) {
    if (keep && existsSync(`${OUT}${this.file}.kicad_sch`) && !process.argv.includes('--reset-yours')) return console.log(`kept ${this.file}.kicad_sch, it is drawn by hand`);
    const names = [...new Set([...this.body.join('\n').matchAll(/\(lib_id "([^"]+)"\)/g)].map(m => m[1]))];
    writeFileSync(`${OUT}${this.file}.kicad_sch`, `(kicad_sch\n\t(version 20250610)\n\t(generator "eeschema")\n\t(generator_version "9.99")\n\t(uuid "${this.file === NAME ? root : id('file ' + this.file)}")\n\t(paper "${this.paper}")\n\t(title_block (title ${q(this.title)}) (date "2026-12-27") (rev "0.1") (company "Fathom") (comment 1 "Draft. Not reviewed for manufacture."))\n\t(lib_symbols\n${names.map(n => '\t\t' + symbol(n).text).join('\n')}\n\t)\n${this.body.join('\n')}\n${extra}\t(embedded_fonts no)\n)\n`);
  }
}
const hx = 'FPGA_Lattice:ICE40HX4K-TQ144', R = ['Device:R_Small', 'Resistor_SMD:R_0805_2012Metric_Pad1.20x1.40mm_HandSolder'], C = ['Device:C_Small', 'Capacitor_SMD:C_0805_2012Metric_Pad1.18x1.45mm_HandSolder'];

const flag = (S, x, y, net) => { x = grid(x); y = grid(y); S.part('power:PWR_FLAG', '#FLG', x, y); S.wire(x, y, x, y + 5.08); S.end(net, x, y + 5.08, 270); };

// ---------------------------------------------------------------- 1. the FPGA
const F = new Sheet('fpga', 'FPGA: holds the Plumb processor', 2, 'A2'), io = u => Object.fromEntries(symbol(hx).units[u].map(p => [p.num, PINS.get(+p.num) ?? (/^VCC/.test(p.name) ? '+3V3' : p.name.startsWith('GND') ? 'GND' : '')]));
const u5 = Object.fromEntries(symbol(hx).units[5].map(p => [p.num, { CDONE: 'FPGA_DONE', '~{CRESET}': 'FPGA_RESET_N', VCC: '+1V2', GND: 'GND', VCC_SPI: '+3V3', VPP_2V5: '+3V3', VPP_FAST: '', VCCPLL0: 'VCCPLL', VCCPLL1: 'VCCPLL', GNDPLL0: 'GNDPLL', GNDPLL1: 'GNDPLL' }[p.name] ?? PINS.get(+p.num) ?? '']));
[[1, 90, 95, 'Top side: addresses for the memory'], [2, 205, 95, 'Right side: high half of each word, and the screen'], [3, 90, 235, 'Bottom side: buttons, sound, clock'], [4, 205, 235, 'Left side: low half of each word, spare legs']].forEach(([u, x, y, s]) => { F.text(s, x - 40, y - 62, 2, true); F.part(hx, 'U1', x, y, { unit: u, nets: io(u) }); });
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
Sc.text('Screen: 320 x 240, ILI9341 controller, 8 data wires.\nIts serial version is rated for 10 million bits a second, only 8 pictures a second. Eight wires at 66 ns a write give up to 98.', 25, 22, 2.2, true);
const lcd = ['+3V3', 'GND', 'LCD_CS_N', 'LCD_DC', 'LCD_WR_N', 'LCD_RD_N', 'LCD_RST_N', ...Array.from({ length: 8 }, (_, i) => 'LCD_D' + i), 'LCD_LED'];
Sc.part('Connector_Generic:Conn_01x16', 'J2', 100, 95, { value: 'SCREEN, order to match the module', foot: 'Connector_PinHeader_2.54mm:PinHeader_1x16_P2.54mm_Vertical', nets: Object.fromEntries(lcd.map((n, i) => [i + 1, n])) });
Sc.text('Backlight switch', 165, 55, 1.8, true); Sc.two(R[0], 'R10', '1k', R[1], 175, 85, 'LCD_BACKLIGHT', 'BL_GATE'); Sc.two(R[0], 'R11', '10k', R[1], 200, 85, 'BL_GATE', 'GND');
Sc.part('Transistor_FET:AO3401A', 'Q1', 240, 85, { nets: { 1: 'BL_GATE_P', 2: '+3V3', 3: 'LCD_LED' } }); Sc.part('Transistor_FET:Q_NMOS_GSD', 'Q2', 240, 130, { value: '2N7002', foot: 'Package_TO_SOT_SMD:SOT-23', nets: { 1: 'BL_GATE', 2: 'GND', 3: 'BL_GATE_P' } }); Sc.two(R[0], 'R12', '10k', R[1], 285, 85, '+3V3', 'BL_GATE_P');
Sc.text('Serial port for messages', 25, 165, 1.8, true); Sc.part('Connector_Generic:Conn_01x03', 'J3', 70, 190, { value: 'SERIAL', foot: 'Connector_PinHeader_2.54mm:PinHeader_1x03_P2.54mm_Vertical', nets: { 1: 'GND', 2: 'UART_TX', 3: 'UART_RX' } });
Sc.text('Spare FPGA legs for later ideas', 140, 165, 1.8, true); Sc.part('Connector_Generic:Conn_01x10', 'J4', 190, 200, { value: 'EXTRA', foot: 'Connector_PinHeader_2.54mm:PinHeader_1x10_P2.54mm_Vertical', nets: { 1: '+3V3', 2: 'GND', ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i + 3, 'EXTRA' + i])) } });
Sc.save();

// ---------------------------------------------------------------- 4 and 5. the sheets for you to draw
const Bt = new Sheet('controls', 'YOURS: buttons and speaker', 5, 'A4');
Bt.text('You draw this sheet. The first button is done as an example.', 20, 20, 2.6, true);
Bt.text('How it works: the resistor holds the wire at 3.3 V, so the FPGA reads 1.\nPressing the button joins the wire to ground, so it reads 0.\n\nTo do:\n1. Copy it for BTN_RIGHT, BTN_UP, BTN_DOWN, BTN_A, BTN_B and BTN_START.\n2. Speaker: AUDIO_PWM through a low-pass filter (1k and 10n) into a PAM8302A amplifier, then the speaker.\n\nQuestion to answer first: with 10k and 3.3 V, how much current flows while a button is pressed?', 20, 30, 1.8);
Bt.two(R[0], 'R20', '10k', R[1], 60, 115, '+3V3', 'BTN_LEFT'); Bt.part('Switch:SW_Push', 'SW1', 115, 118, { value: 'LEFT', foot: 'Button_Switch_SMD:SW_SPST_PTS645Sx43SMTR92', nets: { 1: 'BTN_LEFT', 2: 'GND' } });
Bt.save('', true);
const Pw = new Sheet('power', 'YOURS: battery, charging and supplies', 6, 'A4');
Pw.text('You draw this sheet. It turns USB-C or a battery into the two supplies below.', 20, 20, 2.6, true);
Pw.text('Needed:\n+1V2 for the inside of the FPGA. It must come up first.\n+3V3 for the memory, flash, screen and FPGA legs.\n\nTo do, one block at a time:\n1. USB-C socket, with 5.1k from CC1 to ground and another from CC2 to ground, so a charger gives 5 V.\n2. MCP73831 charger for one lithium cell.\n3. A 3.3 V supply. A cell falls from 4.2 V to about 3.0 V, so think about what happens below 3.3 V.\n4. A 1.2 V supply that starts before the 3.3 V one.\n5. On and off switch.\n\nThe flags below only tell the checker that power will arrive here. Delete them when your supplies are drawn.', 20, 30, 1.8);
Pw.two(C[0], 'C40', '22u', C[1], 60.96, 162.56, '+3V3', 'GND'); Pw.two(C[0], 'C41', '22u', C[1], 101.6, 162.56, '+1V2', 'GND');
Pw.part('power:PWR_FLAG', '#FLG', 60.96, 157.48, { rot: 90 }); Pw.part('power:PWR_FLAG', '#FLG', 101.6, 157.48, { rot: 90 }); Pw.part('power:PWR_FLAG', '#FLG', 60.96, 167.64, { rot: 90 });
Pw.save('', true);

// ---------------------------------------------------------------- the first page
const top = new Sheet(NAME, 'Fathom console: a handheld that runs our own processor', 1, 'A4');
top.text('Fathom console', 20, 20, 5, true); top.text('The computer from the web page, as a real board. Each box is one sheet: double-click to open it.', 20, 31, 2);
const kids = [[F, 25, 50, 'FPGA'], [Mm, 110, 50, 'Memory'], [Sc, 195, 50, 'Screen'], [Bt, 67, 110, 'Buttons and speaker (yours)'], [Pw, 152, 110, 'Power (yours)']];
for (const [s, x, y, n] of kids) top.body.push(`\t(sheet (at ${x} ${y}) (size 65 35) (exclude_from_sim no) (in_bom yes) (on_board yes) (dnp no) (stroke (width 0.2) (type solid)) (fill (color 0 0 0 0)) (uuid "${s.uuid}")\n\t\t(property "Sheetname" ${q(n)} (at ${x} ${y - 1.5} 0) (effects (font (size 2 2)) (justify left bottom)))\n\t\t(property "Sheetfile" "${s.file}.kicad_sch" (at ${x} ${y + 36.5} 0) (effects (font (size 1.27 1.27)) (justify left top)))\n\t\t(instances (project "${NAME}" (path "/${root}" (page "${s.page}")))))`);
top.save('\t(sheet_instances (path "/" (page "1")))\n');
if (!existsSync(`${OUT}${NAME}.kicad_pro`)) writeFileSync(`${OUT}${NAME}.kicad_pro`, JSON.stringify({ meta: { filename: NAME + '.kicad_pro', version: 3 }, schematic: {}, board: {}, sheets: [[root, 'Root'], ...kids.map(([s, , , n]) => [s.uuid, n])] }, null, 2) + '\n');
writeFileSync(`${OUT}sym-lib-table`, '(sym_lib_table\n  (version 7)\n  (lib (name "fathom")(type "KiCad")(uri "${KIPRJMOD}/fathom.kicad_sym")(options "")(descr "Parts KiCad does not have"))\n)\n');
console.log('written', used.size, 'kinds of part');
