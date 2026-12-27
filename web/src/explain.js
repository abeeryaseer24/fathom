// Plain-language descriptions, worked out from the machine's real state.
import { ABI } from './machine.js';
import { BLOCKS } from './world.js';
const say = v => { v |= 0; return Math.abs(v) < 100000 ? String(v) : '0x' + (v >>> 0).toString(16); };
export const num = v => Math.round(v).toLocaleString('en');

/// What the instruction in Execute will read from register r, after forwarding.
export function operand(M, r) {
  if (!r) return 0;
  if (M.reg('mem_valid') && M.reg('mem_wen') && M.reg('mem_rd') === r && !M.reg('mem_is_load')) return M.reg('mem_result');
  if (M.reg('wb_valid') && M.reg('wb_wen') && M.reg('wb_rd') === r) return M.reg('wb_data');
  return M.x_(r);
}
const AT = { 0x20000000: 'the clock counter', 0x20000008: 'the buttons', 0x2000000c: 'the keyboard', 0x20000010: 'the screen page switch', 0x20000014: 'the text output', 0x20000018: 'the frame counter' };
const place = a => { a >>>= 0; return AT[a] || (a >= 0x10040000 && a < 0x10040400 ? `colour ${(a - 0x10040000) >> 2} of the palette` : a >= 0x10000000 && a < 0x10040000 ? (o => `the pixel at ${o % 320}, ${Math.floor(o / 320)}`)(a % 0x20000) : `address ${a.toString(16)}`); };
export function explain(M, pc) {
  const w = M.word(pc), op = w & 127, rd = w >>> 7 & 31, r1 = w >>> 15 & 31, r2 = w >>> 20 & 31, f3 = w >>> 12 & 7, i12 = w >> 20;
  const A = operand(M, r1), B = operand(M, r2), a = A | 0, n = ABI, to = n[rd];
  const math = (x, y) => {
    const alt = w >>> 30 & 1, r = [op === 0x33 && alt ? x - y : x + y, x << (y & 31), +(x < y), +((x >>> 0) < (y >>> 0)), x ^ y, alt ? x >> (y & 31) : x >>> (y & 31), x | y, x & y][f3] | 0;
    if (f3 === 0) return y < 0 && op !== 0x33 ? `Take ${say(-y)} from ${say(x)} to get ${say(r)}` : `${op === 0x33 && alt ? 'Subtract: ' + say(x) + ' minus ' : 'Add: ' + say(x) + ' plus '}${say(y)} is ${say(r)}`;
    if (f3 === 2 || f3 === 3) return `Is ${say(x)} less than ${say(y)}? ${r ? 'Yes, so 1' : 'No, so 0'}`;
    if (f3 === 1 || f3 === 5) return `Shift the bits of ${say(x)} ${f3 === 1 ? 'left' : 'right'} by ${y & 31} to get ${say(r)}`;
    return `Combine ${say(x)} and ${say(y)} bit by bit (${{ 4: 'XOR', 6: 'OR', 7: 'AND' }[f3]}) to get ${say(r)}`;
  };
  switch (op) {
    case 0x13: if (w === 0x13) return 'Do nothing for one step.'; if (!rd) return 'Do nothing.'; if (f3 === 0 && !r1) return `Put ${say(i12)} in ${to}.`; if (f3 === 0 && !i12) return `Copy ${say(a)} from ${n[r1]} into ${to}.`; return math(a, f3 === 1 || f3 === 5 ? r2 : i12) + `, and keep it in ${to}.`;
    case 0x33: return math(a, B | 0) + `, and keep it in ${to}.`;
    case 0x03: return `Load from ${place(a + i12)} into ${to}.`;
    case 0x23: return `Store ${say([B << 24 >> 24, B << 16 >> 16, B][f3] ?? B)} at ${place(a + ((w >> 25 << 5) | rd))}.`;
    case 0x63: { const b = B | 0, t = [a === b, a !== b, 0, 0, a < b, a >= b, A < B, A >= B][f3], q = [`Is ${say(a)} equal to ${say(b)}`, `Is ${say(a)} different from ${say(b)}`, '', '', `Is ${say(a)} less than ${say(b)}`, `Is ${say(a)} at least ${say(b)}`, `Is ${say(a)} below ${say(b)}`, `Is ${say(a)} at least ${say(b)}`][f3]; return `${q}? ${t ? 'Yes, so jump' : 'No, so carry on with the next instruction'}.`; }
    case 0x6f: return rd ? `Call ${M.func(pc + ((w >> 31 << 20) | (w & 0xff000) | (w >>> 9 & 0x800) | (w >>> 20 & 0x7fe))) || 'a function'}, and remember the way back in ${to}.` : 'Jump to another place in the program.';
    case 0x67: return rd ? 'Call the function whose address is in a register.' : r1 === 1 ? 'Return to whoever called this function.' : 'Jump to the address in a register.';
    case 0x37: return `Put the big number 0x${(w & 0xfffff000 >>> 0).toString(16).replace('-', '')} in ${to}.`.replace(/0x[\da-f]+/, '0x' + ((w & 0xfffff000) >>> 0).toString(16));
    case 0x17: return `Work out an address near this instruction and keep it in ${to}.`;
    default: return 'A system instruction: it reads or changes the control registers.';
  }
}
export const GATE = { INV: 'NOT gate', BUF: 'buffer', NAND: 'NAND gate', NOR: 'NOR gate', AOI: 'AND-OR-invert gate', OAI: 'OR-AND-invert gate', XOR: 'XOR gate', XNOR: 'XNOR gate', MUX: 'chooser', DFFE: 'flip-flop with enable', DFF: 'flip-flop' };
export const gateName = k => GATE[k.name] || GATE[k.name.replace(/\d+$/, '')] || k.name;
export function cellFacts(W) {
  const M = W.M, c = W.focusCell, k = M.kinds[c.kind], block = M.chip.blocks[c.block].name;
  const n = M.gatesOn ? M.nets() : null, was = n && M.netsBefore();
  const wire = (id) => M.chip.names[id]?.replace(/^u_\w+?\./, '') || '';
  return { c, k, name: gateName(k), block: BLOCKS[block][0].toLowerCase(), ins: k.inputs.map((q, i) => ({ pin: k.nodes[q], v: n ? n[c.ins[i]] : 0, was: n ? was[c.ins[i]] : 0, from: wire(c.ins[i]) })), out: n ? n[c.out] : 0, outWas: n ? was[c.out] : 0, drives: wire(c.out), fan: M.sinks.get(c.out)?.length || 0 };
}
export function gateSentence(f) {
  const v = f.ins.map(i => i.v), list = v.length > 1 ? v.slice(0, -1).join(', ') + ' and ' + v.at(-1) : v[0], art = /^[AO]/.test(f.name) || f.name === 'XOR gate' || f.name === 'XNOR gate' ? 'An' : 'A';
  const where = `${art} ${f.name} in the ${f.block}`;
  if (f.k.ff) return `${where}. It remembers one bit${f.drives ? `, ${f.drives}` : ''}, and may only change when the clock ticks. It holds ${f.out} now.`;
  return `${where}. ${v.length > 1 ? 'Inputs' : 'Input'} ${list}, so the output is ${f.out}${f.out !== f.outWas ? `. It was ${f.outWas} one clock ago` : ''}.`;
}
