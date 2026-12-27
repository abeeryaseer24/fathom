// Panels: Learn, Inspect and Edit.
import { ABI, CLOCK } from './machine.js';
import { LESSONS } from './lessons.js';
import { tokens, STAGES } from './world.js';
import { css } from './theme.js';
import { num } from './explain.js';
export const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const k in props) k in e && k !== 'list' ? e[k] = props[k] : e.setAttribute(k, props[k]); e.append(...kids.flat().filter(k => k != null)); return e; };
const $ = s => document.querySelector(s);
const hex8 = v => (v >>> 0).toString(16).padStart(8, '0');

export class Panel {
  constructor(app) {
    this.app = app; this.mode = null; this.tab = 'Pipeline'; this.hexa = false; this.at = 0; this.old = new Uint32Array(32); this.doneSet = new Set(JSON.parse(localStorage.getItem('fathom.done') || '[]'));
    document.querySelectorAll('#tools button').forEach(b => b.onclick = () => this.open(this.mode === b.dataset.panel ? null : b.dataset.panel));
    $('#side .x').onclick = () => this.open(null);
  }
  open(mode, tab) {
    if (mode) this.app.tour?.end(true);
    if (tab) this.tab = tab;
    const from = this.mode;
    this.mode = mode; this.lesson = null;
    const s = $('#side'); s.hidden = !mode; s.className = mode || ''; document.body.classList.toggle('open', !!mode);
    document.querySelectorAll('#tools button').forEach(b => b.setAttribute('aria-pressed', b.dataset.panel === mode));
    this.app.layout();
    if (mode) { $('#side h2').textContent = { learn: 'Learn', inspect: 'Inspect', edit: 'Your program' }[mode]; this[mode](); }
    else if (from) $(`#tools [data-panel=${from}]`).focus({ preventScroll: true });
  }
  get body() { return $('#side .body'); }
  show(...k) { this.body.replaceChildren(...k.flat().filter(Boolean)); this.body.scrollTop = 0; }

  // ------------------------------------------------------------ lessons
  learn() {
    this.show(el('p', { textContent: 'Six short lessons, from the game down to the transistors. Each one uses the running machine.' }), el('div', { style: 'margin-top:16px' },
      LESSONS.map((l, i) => el('button', { className: 'lesson' + (this.doneSet.has(i) ? ' done' : ''), onclick: () => this.teach(i, 0) }, el('strong', { textContent: l.title }), el('span', { className: 'quiet', textContent: l.about })))),
      el('h3', { textContent: 'This computer and your PC' }),
      el('table', { className: 'versus' }, [['', 'Fathom', 'A normal laptop'], ['Clock', '12.5 million ticks a second', '3 to 5 billion'], ['Memory', '128 KB', '16 GB, about 130,000 times more'], ['Processor', '1 core, 1 step a tick at most', '8 or more cores, several steps a tick'], ['Switches', '90,712 in the processor', 'Billions'], ['Screen', '76,800 dots', 'About 2 million'], ['Also has', 'Timer, keyboard, buttons', 'Disk, network, sound, Windows']].map((r, n) => el('tr', {}, r.map((c, i) => el(n && i ? 'td' : 'th', { textContent: c }))))),
      el('p', { className: 'quiet', textContent: 'The way it works is the same: a program in memory, a processor that follows it one step after another, and numbers that become a picture.' }),
      el('h3', { textContent: 'What is real here' }),
      el('p', { className: 'quiet', textContent: 'Every gate of the processor is simulated, and so is every transistor inside those gates, as an on or off switch. The curves at the bottom use textbook equations. Program memory and the screen are simulated as plain storage, without transistors. The same processor is written in Verilog and gives the same result on every clock in our tests. It has not been run on a real FPGA.' }));
  }
  teach(i, k) {
    const L = LESSONS[i], s = L.steps[k], last = k === L.steps.length - 1;
    this.lesson = [i, k];
    $('#side h2').textContent = L.title;
    if (k === 0) this.app.go(L.depth);
    const redo = () => { s.do?.(this.app.actions); };
    const next = () => { if (!last) return this.teach(i, k + 1); this.doneSet.add(i); localStorage.setItem('fathom.done', JSON.stringify([...this.doneSet])); if (i + 1 < LESSONS.length) this.teach(i + 1, 0); else { $('#side h2').textContent = 'Learn'; this.lesson = null; this.learn(); } };
    const ask = s.ask && el('div', { className: 'ask' }, el('p', {}, el('strong', { textContent: s.ask.q })), s.ask.options.map((o, n) => el('label', {}, el('input', { type: 'radio', name: 'q', onchange: e => {
      ask.querySelectorAll('label').forEach(x => x.className = ''); e.target.parentNode.className = n === s.ask.right ? 'yes' : 'no'; ask.lastChild.textContent = n === s.ask.right ? 'Right. ' + s.ask.why : 'Not quite. Try another one.'; } }), o)), el('p', { style: 'margin-top:12px', role: 'status' }));
    redo();
    if (this.mode !== 'learn') { this.lesson = [i, k]; $('#side').hidden = false; }
    this.show(el('div', { className: 'bar', 'aria-label': `Step ${k + 1} of ${L.steps.length}` }, L.steps.map((_, n) => el('i', { className: n <= k ? 'on' : '' }))), el('div', { className: 'teach' }, s.text.map(t => el('p', { textContent: t }))), ask,
      el('div', { className: 'row', style: 'margin-top:20px' }, el('button', { className: 'btn main', textContent: !last ? 'Next' : i + 1 < LESSONS.length ? 'Next lesson' : 'Finish', onclick: next }), k > 0 && el('button', { className: 'btn', textContent: 'Previous', onclick: () => this.teach(i, k - 1) }), s.do && el('button', { className: 'btn', textContent: 'Show again', onclick: redo }), el('button', { className: 'x', textContent: 'All lessons', style: 'margin-left:auto', onclick: () => { this.lesson = null; $('#side h2').textContent = 'Learn'; this.learn(); } })));
  }

  // ------------------------------------------------------------ inspect
  inspect() {
    this.live = el('div');
    this.show(el('div', { className: 'tabs', role: 'tablist' }, ['Pipeline', 'Registers', 'Variables', 'Memory', 'Breakpoints', 'Output', 'Time'].map(t => el('button', { textContent: t, role: 'tab', 'aria-selected': t === this.tab, onclick: () => { this.tab = t; this.inspect(); } }))), this.live);
    this.live.replaceChildren(...(this['make' + this.tab]?.() || []));
    this.tick(true);
  }
  tick(force) {
    if (this.mode !== 'inspect') return;
    const now = performance.now(); if (!force && now - (this.t || 0) < 90) return; this.t = now;
    this['draw' + this.tab]?.();
  }
  drawPipeline() {
    const M = this.app.M, r = M.reg, st = [[1, r('pc')], [r('id_valid'), r('id_pc')], [r('ex_valid'), r('ex_pc')], [r('mem_valid'), r('mem_pc')], [r('wb_valid'), r('wb_pc')]];
    const w = M.word(r('ex_pc')), uses = [w >>> 15 & 31, [0x33, 0x23, 0x63].includes(w & 127) ? w >>> 20 & 31 : 0], notes = [];
    if (r('ex_valid')) for (const q of new Set(uses)) if (q) {
      if (r('mem_valid') && r('mem_wen') && r('mem_rd') === q) notes.push(`Execute gets ${ABI[q]} straight from the Memory stage.`);
      else if (r('wb_valid') && r('wb_wen') && r('wb_rd') === q) notes.push(`Execute gets ${ABI[q]} straight from the Write back stage.`);
    }
    if (!r('ex_valid') && r('mem_valid') && r('mem_is_load')) notes.push('Decode had to wait one clock for a load to finish.');
    if (!r('id_valid') && !r('ex_valid')) notes.push('A jump was taken, so the two instructions behind it were thrown away.');
    const n = M.x.cycle_count(), k = M.x.retired();
    this.live.replaceChildren(el('div', { className: 'stages' }, STAGES.flatMap(([name], i) => { const p = M.pos(st[i][1]); return [el('div', { textContent: name }), el('div', {}, el('div', { className: 'mono' + (st[i][0] ? '' : ' gone'), textContent: st[i][0] ? M.asm(st[i][1]) : 'empty' }), st[i][0] && p ? el('div', { className: 'quiet', textContent: `${p.file ? 'library' : 'line'} ${p.file ? 'line ' : ''}${p.line}` }) : '')]; })),
      el('p', { style: 'min-height:3em;margin-top:12px', textContent: notes.join(' ') || 'Nothing is waiting, and no value is being passed back.' }),
      el('p', { className: 'quiet', textContent: `${num(k)} instructions finished in ${num(n)} clocks, which is ${(n / Math.max(1, k)).toFixed(2)} clocks for each one.` }));
  }
  makeRegisters() { return [el('div', { className: 'row', style: 'margin-top:0' }, el('button', { className: 'btn', textContent: this.hexa ? 'Show decimal' : 'Show hexadecimal', onclick: () => { this.hexa = !this.hexa; this.inspect(); } })), this.grid = el('div', { className: 'regs' }), el('p', { className: 'quiet', style: 'margin-top:12px', textContent: 'Pink marks a value that just changed. zero always holds 0, ra is the return address, sp is the stack.' })]; }
  drawRegisters() {
    const M = this.app.M;
    this.grid.replaceChildren(...Array.from({ length: 32 }, (_, n) => { const i = (n >> 1) + (n & 1) * 16, v = M.x_(i), c = this.old[i] !== v; this.old[i] = v; return el('div', { className: c ? 'new' : '' }, el('b', { textContent: ABI[i], title: 'x' + i }), el('span', { textContent: this.hexa ? hex8(v) : String(v | 0) })); }));
  }
  drawVariables() {
    const M = this.app.M;
    if (M.kind) return this.live.replaceChildren(el('p', { textContent: 'This program is in assembly, which has no named variables. Look at Registers and Memory.' }));
    const sym = new Map(M.program.symbols), rows = [], here = M.pos(M.reg('ex_pc')), pack = here && (here.file << 24 | here.line);
    const value = (ty, a) => { const w = M.word(a & ~3), s = (a & 3) * 8; if (/\[|struct /.test(ty) && !/\*$/.test(ty)) return `${ty}, at ${a.toString(16)}`; if (/\*$/.test(ty)) return '0x' + w.toString(16); return /char/.test(ty) ? String(w >>> s & 255) : /short/.test(ty) ? String(w >>> s << 16 >> 16) : /uint/.test(ty) ? String(w) : String(w | 0); };
    let fn = null; const locals = [];
    for (const l of M.program.debug.split('\n')) {
      const f = l.split('\t');
      if (f[0] === 'func') fn = f[1];
      if (f[0] === 'local' && fn === M.func(M.reg('ex_pc')) && pack >= +f[4] && pack <= +f[5]) locals.push([f[1], /^x/.test(f[3]) ? (/\*/.test(f[2]) ? '0x' + M.x_(+f[3].slice(1)).toString(16) : String(M.x_(+f[3].slice(1)) | 0)) : value(f[2], (M.x_(2) + parseInt(f[3].replace(/\D+/g, ''))) >>> 0)]);
      if (f[0] === 'global' && +f[3] >> 24 === 0 && sym.has(f[1])) rows.push([f[1], value(f[2], sym.get(f[1]))]);
    }
    const table = v => el('ul', { className: 'list mono' }, v.map(([n, x]) => el('li', {}, el('span', { textContent: n }), el('span', { textContent: x }))));
    this.live.replaceChildren(...[locals.length && el('h3', { style: 'margin-top:0', textContent: `Inside ${M.func(M.reg('ex_pc'))}` }), locals.length && table(locals), el('h3', { textContent: 'Whole program' }), rows.length ? table(rows) : el('p', { textContent: 'This program has no global variables.' }), el('p', { className: 'quiet', style: 'margin-top:12px', textContent: 'Values inside a function are only certain while the clock is stopped at the start of a line.' })].filter(Boolean));
  }
  makeMemory() {
    const go = v => { this.at = (v >>> 0) & ~15; this.tick(true); };
    const f = el('input', { className: 'field mono', value: this.at.toString(16), 'aria-label': 'Address in hexadecimal', onchange: e => go(parseInt(e.target.value, 16) || 0) });
    const jump = (n, v) => el('button', { className: 'btn', textContent: n, onclick: () => { const a = v(); f.value = a.toString(16); go(a); } });
    return [el('div', { className: 'row', style: 'margin-top:0' }, f, jump('Program', () => 0), jump('Stack', () => this.app.M.x_(2)), jump('Screen', () => 0x10000000)), this.dump = el('div', { className: 'hex' }), el('div', { className: 'row' }, el('button', { className: 'btn', textContent: 'Earlier', onclick: () => { go(Math.max(0, this.at - 256)); f.value = this.at.toString(16); } }), el('button', { className: 'btn', textContent: 'Later', onclick: () => { go(this.at + 256); f.value = this.at.toString(16); } }))];
  }
  drawMemory() {
    const M = this.app.M; let t = '';
    for (let r = 0; r < 20; r++) { const a = this.at + r * 16; let h = '', c = ''; for (let k = 0; k < 4; k++) { const w = M.word(a + 4 * k); for (let b = 0; b < 4; b++) { const v = w >>> 8 * b & 255; h += v.toString(16).padStart(2, '0') + (b === 3 ? '  ' : ' '); c += v > 31 && v < 127 ? String.fromCharCode(v) : '.'; } } t += a.toString(16).padStart(8, '0') + '  ' + h + c + '\n'; }
    this.dump.textContent = t;
  }
  makeBreakpoints() {
    const A = this.app, f = el('input', { className: 'field', type: 'number', min: 1, 'aria-label': 'Line number', placeholder: 'Line' });
    return [el('p', { textContent: 'The clock stops when the machine reaches one of these lines. You can also click a line number in the program.' }), el('form', { className: 'row', onsubmit: e => { e.preventDefault(); const ok = A.toggleBreak(0, +f.value, true); this.said.textContent = ok ? '' : 'No instruction comes from that line. Try the next one.'; if (ok) f.value = ''; this.tick(true); } }, f, el('button', { className: 'btn', textContent: 'Add breakpoint' })), this.said = el('p', { role: 'status', className: 'quiet' }), this.bl = el('ul', { className: 'list' })];
  }
  drawBreakpoints() {
    const A = this.app, M = A.M, v = [...A.breaks];
    if (this.blKey === v.join() + M.name && this.bl.children.length) return; this.blKey = v.join() + M.name;
    this.bl.replaceChildren(...(v.length ? v.map(k => { const file = k >> 24, line = k & 0xffffff; return el('li', {}, el('span', { className: 'mono', textContent: `${file ? 'library ' : ''}${line}  ${(file ? M.library : M.source)[line - 1].trim().slice(0, 34)}` }), el('button', { className: 'x', textContent: 'Remove', onclick: () => { A.toggleBreak(file, line); this.tick(true); } })); }) : [el('li', { textContent: 'No breakpoints yet.' })]));
  }
  makeOutput() { return [el('p', { textContent: 'Text the program prints with print() or print_number() appears here.' }), this.txt = el('pre', { className: 'out mono', style: 'margin-top:12px' })]; }
  drawOutput() { const t = this.app.M.console(); if (this.txt.textContent !== t) this.txt.textContent = t.slice(-6000); }
  makeTime() {
    const A = this.app, M = A.M, end = Math.max(A.furthest, M.x.cycle_count());
    const jump = c => { A.pause(); A.seek(Math.min(A.furthest, Math.max(0, c))); this.tick(true); };
    return [el('p', { textContent: 'The machine can go back to any clock since it was switched on. It restores a saved copy and runs forward to the exact clock.' }), this.scrub = el('input', { type: 'range', min: 0, max: end, step: 1, value: M.x.cycle_count(), 'aria-label': 'Clock number', style: 'width:100%;margin-top:14px', onchange: e => jump(+e.target.value) }), this.when = el('p', {}),
      el('div', { className: 'row' }, el('button', { className: 'btn', textContent: 'Back 1 second', onclick: () => jump(M.x.cycle_count() - CLOCK) }), el('button', { className: 'btn', textContent: 'Back 1 frame', onclick: () => jump(M.x.cycle_count() - 210000) }), el('button', { className: 'btn', textContent: 'Restart', onclick: () => jump(0) })),
      el('h3', { textContent: 'Do the two simulators agree?' }), this.agree = el('p')];
  }
  drawTime() {
    const A = this.app, M = A.M, c = M.x.cycle_count();
    if (document.activeElement !== this.scrub || A.running) { this.scrub.max = A.furthest; this.scrub.value = c; }
    this.when.textContent = `Clock ${num(c)}, ${(c / CLOCK).toFixed(3)} seconds of machine time.`;
    this.agree.textContent = M.pin(11) ? 'No. ' + M.mismatch() : `Yes. When you are deep enough to see gates, the gates themselves run the machine, and the fast simulator runs next to them and compares every register on every clock. ${num(M.x.checked())} clocks compared since this program started, 0 differences.`;
  }

  // ------------------------------------------------------------ editor
  edit() {
    const A = this.app, area = el('textarea', { spellcheck: false, autocapitalize: 'off', autocomplete: 'off', 'aria-label': 'Program text' }), ink = el('div', { className: 'ink', 'aria-hidden': 'true' }), errs = el('ul', { className: 'errs', role: 'status' });
    const lang = el('select', { 'aria-label': 'Language', style: 'border:1px solid;padding:8px' }, el('option', { value: 0, textContent: 'Sea' }), el('option', { value: 1, textContent: 'Assembly' }));
    area.value = A.draft.source; lang.value = A.draft.kind;
    let bad = new Set();
    const paint = () => { ink.replaceChildren(...area.value.split('\n').map((l, i) => el('span', { className: 'l' + (bad.has(i + 1) ? ' bad' : '') }, [...(+lang.value ? asmTokens(l) : tokens(l))].map(([s, c]) => c ? el('span', { textContent: s, style: 'color:' + css(c) }) : s)))); };
    const keep = () => { A.draft = { source: area.value, kind: +lang.value }; paint(); };
    const go = () => {
      const e = A.compileDraft();
      bad = new Set(e.filter(x => !x.file).map(x => x.line)); paint();
      errs.replaceChildren(...e.slice(0, 5).map(x => el('li', {}, el('button', { textContent: `${x.file ? 'Library line' : 'Line'} ${x.line}: ${x.msg}`, onclick: () => { const at = area.value.split('\n').slice(0, x.line - 1).join('\n').length + (x.line > 1 ? 1 : 0); area.focus(); area.setSelectionRange(at, at); area.closest('.code').scrollTop = (x.line - 6) * 20.8; } }))));
      if (!e.length) errs.replaceChildren(el('li', { style: 'color:#1b7f4f', textContent: `Running. ${num(A.M.program.text / 4)} instructions, ${num(A.M.program.bytes)} bytes.` }));
    };
    area.oninput = keep; 
    lang.onchange = () => { if (+lang.value && !/^\s*(\.|\w+:)/m.test(area.value)) { area.value = A.M.kind === 0 && area.value === A.M.source.join('\n') ? A.M.program.asm : SAMPLE; } else if (!+lang.value) area.value = A.starter; keep(); };
    area.onkeydown = e => { e.stopPropagation(); if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); area.setRangeText('    ', area.selectionStart, area.selectionEnd, 'end'); keep(); } if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } if (e.key === 'Escape') this.open(null); };
    this.show(el('div', { className: 'row', style: 'margin-top:0' }, el('button', { className: 'btn main', textContent: 'Run', onclick: go, title: 'Ctrl and Enter' }), lang, el('button', { className: 'btn', textContent: 'Start from the open program', onclick: () => { lang.value = A.M.kind; area.value = A.M.source.join('\n'); keep(); } }), el('details', { style: 'width:100%' }, el('summary', { textContent: 'What can I use?', style: 'cursor:pointer;padding:4px 0' }), el('p', { className: 'quiet' }, 'Sea looks like C: int, uint, char, short, arrays, pointers, structs, if, while, for and functions. Drawing: clear, pixel, line, rect, circle, disc, triangle, text, number, then show to put it on the screen. Input: pressed(LEFT), pressed(A), get_key(). Also sin, cos, sqrt, random, print. The whole library is readable in the page: step into any of these functions.'))),
      el('div', { className: 'code' }, area, ink), errs);
    paint();
  }
}
const SAMPLE = `# Paints the screen one word at a time.
    .text
_start:
    li   t0, 0x10000000     # screen memory
    li   t1, 76800          # bytes to fill
    li   t2, 0
    li   t3, 0x10040000     # palette
    li   t4, 0xff8800
    sw   t4, 4(t3)          # colour 1 is orange
    li   t5, 0x01010101
loop:
    add  t6, t0, t2
    sw   t5, 0(t6)
    addi t2, t2, 4
    blt  t2, t1, loop
done:
    j    done
`;
function* asmTokens(l) { const h = l.indexOf('#'), c = h < 0 ? l : l.slice(0, h); const m = c.match(/^(\s*)([\w.$@]+:)?(\s*)(\S*)(.*)$/); if (m) { yield [m[1] + (m[2] || ''), [0.6, 0.32, 0.1]]; yield [m[3] + m[4], [0.12, 0.43, 0.55]]; yield [m[5], null]; } if (h >= 0) yield [l.slice(h), [0.37, 0.47, 0.52]]; }
