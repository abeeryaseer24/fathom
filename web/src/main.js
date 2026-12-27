import '@fontsource-variable/archivo/standard.css';
import '@fontsource-variable/martian-mono/standard.css';
import './style.css';
import { loadMachine, CLOCK } from './machine.js';
import { makeAtlas } from './text.js';
import { World, BLOCKS } from './world.js';
import { shared } from './boxes.js';
import { smooth, css, mix } from './theme.js';
import { Panel, el } from './ui.js';
import { explain, cellFacts, gateSentence, num } from './explain.js';
import { drawWaves } from './waves.js';
import { Tour } from './tour.js';

const $ = s => document.querySelector(s), LEVELS = ['Game', 'Program', 'Instructions', 'Processor', 'Gates', 'Transistors'];
const REAL = [
  'your screen works the same way, with about 2 million dots instead of 76,800.',
  'the browser, your games and Windows are programs like this one, with millions of lines.',
  'an Intel or AMD processor also follows small steps like these, in a language called x86. Most phones use ARM.',
  'the processor does these same five jobs, but on several cores, with many steps at once, billions of ticks a second.',
  'the same kinds of gates do the work. There are just far more of them.',
  'billions of switches like these sit on a chip the size of a fingernail.'];
const FRAME_CYCLES = 210000, PROGRAMS = [['trench', 'Trench, a game'], ['solid', 'Solid, a drawing demo'], ['yours', 'Yours, to change']];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let M, W;

const app = window.fathom = {
  REAL,
  running: true, manual: null, breaks: new Set(), aim: null, acc: 0, phase: 1, furthest: 0, measured: 0, files: {}, starter: '', draft: null, tick: 0,
  go(d) { W.go(d); W.settled = null; },
  pause() { app.running = false; app.aim = null; buttons(); },
  resume() { if (M.exited !== null) app.restart(); app.running = true; app.resumed = true; buttons(); },
  restart() { boot(M.program, M.source.join('\n'), M.name, M.kind); },
  layout() { const s = $('#side'), phone = innerWidth <= 760; document.body.style.setProperty('--side', (phone || s.hidden ? 0 : s.offsetWidth) + 'px'); document.body.style.setProperty('--foot', $('#foot').offsetHeight + 'px'); W.setInset(phone ? { r: 0, b: s.hidden ? $('#foot').offsetHeight + (W.goal < 0.6 && touch ? 214 : 0) : innerHeight * 0.56, t: $('#top').offsetHeight, l: 0 } : { r: s.hidden ? $('#parts').offsetWidth : s.offsetWidth, b: 0, t: 0, l: $('#col').offsetWidth }); },
  addresses(file, line) { const k = file * 2 ** 24 + line, r = []; for (const [a, p] of M.lineAt) if (p === k && a < M.program.text) r.push(a); return r; },
  toggleBreak(file, line, on) {
    const k = file * 2 ** 24 + line, first = app.addresses(file, line)[0];
    if (first === undefined) return false;
    if (app.breaks.has(k) && !on) { app.breaks.delete(k); M.x.set_break(first, 0); } else { app.breaks.add(k); M.x.set_break(first, 1); }
    W.breakLines = app.breaks; return true;
  },
  /// Let the machine run until it really reaches this line, then carry on slowly from there.
  aimAt(file, line, patience = 3 * CLOCK) { const a = app.addresses(file, line); app.aim = a.length ? { a, left: patience, line } : null; },
  arrive() { // run now, up to a few frames' worth, and stop on the aim
    if (!app.aim) return false;
    M.x.use_gates(0);
    const t = performance.now();
    M.x.clear_breaks(); for (const a of app.aim.a) M.x.set_break(a, 1);
    let hit = 0;
    while (!hit && app.aim.left > 0 && performance.now() - t < 14) { app.aim.left -= M.x.run(100000); hit = M.refresh() && M.hit; if (M.exited !== null) break; }
    M.x.clear_breaks(); restoreBreaks();
    if (hit || app.aim.left <= 0 || M.exited !== null) { app.aim = null; app.phase = 1; app.acc = 0; }
    follow(true);
    return hit;
  },
  seek(c) {
    M.x.use_gates(0);
    if (W.goal > 2.4 && c > 0) { M.x.seek(c - 1); M.x.use_gates(1); M.x.step_cycle(); } else M.x.seek(c);
    M.refresh(); if (M.gatesOn) W.readNets(); app.phase = 1; follow(true);
  },
  step(dir) {
    app.pause();
    const u = unit(), here = M.x.cycle_count();
    if (dir < 0) {
      if (u === 'frame') app.seek(Math.max(0, here - FRAME_CYCLES));
      else if (u === 'clock') app.seek(Math.max(0, here - 1));
      else { M.x.use_gates(0); u === 'line' ? M.x.back_line() : M.x.back_instruction(); M.refresh(); follow(true); }
    } else if (u === 'frame') { const v = M.pin(15); M.x.use_gates(0); for (let n = 0; n < 22 && M.pin(15) === v; n++) { M.x.run(10500); M.refresh(); } }
    else if (u === 'clock') tickOnce();
    else { M.x.use_gates(0); u === 'line' ? M.x.step_line() : M.x.step_instruction(); M.refresh(); follow(true); }
    app.furthest = Math.max(app.furthest, M.x.cycle_count());
    panel.tick(true); note();
  },
  compileDraft() {
    const p = M.compile(app.draft.source, app.draft.kind);
    localStorage.setItem('fathom.draft', JSON.stringify(app.draft));
    if (!p.ok) return p.errors;
    boot(p, app.draft.source, 'yours', app.draft.kind); $('#program').value = 'yours'; app.running = true; buttons();
    return [];
  },
  actions: {
    scene: n => { if (M.name !== n || n === 'yours') load(n); app.running = true; app.manual = null; buttons(); }, pause: () => app.pause(), resume: () => app.resume(), go: d => app.go(d), panel: (p, t) => { if (innerWidth > 760) lessonNote(t); },
    toLine: t => { const i = M.source.findIndex(l => l.includes(t)); if (i < 0) return; M.x.run(4 * FRAME_CYCLES); app.aimAt(0, i + 1); while (app.aim) app.arrive(); W.focusLine = { file: 0, line: i + 1 }; },
    block: n => { app.go(3); W.hotBlock = n; app.picked = 'block'; }, cell: n => { const c = M.driver.get(M.netId.get(n)); if (c) { W.selectCell(c); app.picked = 'cell'; } },
    cellKind: (n) => { const [x, y] = W.want[4], c = W.nearest(x, y, c => M.kinds[c.kind].name === n); if (c) { W.selectCell(c); app.picked = 'cell'; } }, waves: on => waves(on),
  },
};
const lessonNote = () => {};
const touch = matchMedia('(pointer: coarse)').matches;
const unit = () => W.goal < 0.6 ? 'frame' : W.goal < 1.5 ? 'line' : W.goal < 2.5 ? 'instruction' : 'clock';
const restoreBreaks = () => { for (const k of app.breaks) { const a = app.addresses(k >> 24, k & 0xffffff)[0]; if (a !== undefined) M.x.set_break(a, 1); } };
let panel;

// ---------------------------------------------------------------- programs
async function load(name) {
  if (name === 'yours') { const d = app.draft; const p = M.compile(d.source, d.kind); if (p.ok) return boot(p, d.source, 'yours', d.kind); return boot(M.compile(app.starter), app.starter, 'yours'); }
  boot(M.compile(app.files[name]), app.files[name], name);
}
function boot(p, src, name, kind = 0) {
  M.boot(p, src, name, kind);
  Object.assign(app, { breaks: new Set(), aim: null, acc: 0, phase: 1, furthest: 0, heatAt: 0 });
  Object.assign(W, { breakLines: app.breaks, picked: false, heatLine: new Map(), focusPc: 0 });
  const main = M.source.findIndex(l => /\bmain\s*\(/.test(l)); W.focusLine = { file: 0, line: Math.max(1, main + 1) }; W.want[1][1] = W.pan[1][1] = -W.focusLine.line;
  if (!kind) skipSetup();
  $('#program').value = name; keys = 0; buttons(); parts();
}
/// The library sets up the colours before main starts. Do that part at once, so people meet the program first.
function skipSetup() {
  const at = M.program.symbols.find(s => s[0] === 'main')?.[1]; if (at === undefined) return;
  M.x.clear_breaks(); M.x.set_break(at, 1); M.x.run(400000); M.x.clear_breaks(); M.refresh();
}

// ---------------------------------------------------------------- the parts of the program
function parts() {
  const src = M.source, list = app.parts = [];
  if (!M.kind) src.forEach((l, i) => { const m = /^(?:[a-z]\w*[\s*]+)+(\w+)\([^;]*\)\s*\{/.exec(l); if (m) list.push({ name: m[1], line: i + 1, about: /^\/\/\s*(.*)/.exec(src[i - 1] || '')?.[1] || '' }); });
  $('#parts ol').replaceChildren(...[...list].reverse().map(p => el('li', {}, el('button', { onclick: () => { W.held = true; W.want[1][1] = W.pan[1][1] = -Math.min(p.line + 9, src.length); W.focusLine = { file: 0, line: p.line }; app.mark = p.line; } }, el('strong', { textContent: p.name }), el('span', { textContent: p.about })))));
  app.partAt = null;
}
function showParts(l) {
  const box = $('#parts'), on = l === 1 && app.parts?.length > 2 && $('#side').hidden && innerWidth > 1100;
  if (box.hidden === on) { box.hidden = !on; app.layout(); }
  if (W.held && l !== 1) W.held = false;
  $('#unhold').hidden = !W.held;
  if (!on || W.focusLine.file) return;
  const k = app.parts.findLastIndex(p => p.line <= W.focusLine.line), i = app.parts.length - 1 - k;
  if (k !== app.partAt) { app.partAt = k; [...box.querySelectorAll('li')].forEach((e, n) => e.classList.toggle('here', n === i)); }
}

// ---------------------------------------------------------------- the clock
const RATE = [CLOCK, CLOCK, 2, 1.2, 0.55, 0.35];
function autoRate() { const d = Math.min(5, Math.max(0, W.d)), i = Math.min(4, Math.floor(d)), t = smooth(0.12, 0.8, d - i); return Math.exp(Math.log(RATE[i]) + (Math.log(RATE[i + 1]) - Math.log(RATE[i])) * t); }
const rate = () => app.manual ?? autoRate();
const toSlider = r => Math.log(r / 0.25) / Math.log(CLOCK / 0.25) * 1000, fromSlider = v => 0.25 * Math.exp(v / 1000 * Math.log(CLOCK / 0.25));
function tickOnce() { M.x.use_gates(1); M.x.run(1); M.refresh(); W.readNets(); app.phase = calm.matches ? 1 : 0; follow(true); }
function advance(dt) {
  if (app.aim && (app.running ? W.d > 1.25 : true)) { app.arrive(); M.refresh(); if (app.aim) { if (W.goal > 2) W.d = Math.min(W.d, 2); return; } }
  const r = rate(), deep = W.d > 2.35;
  if (!app.running) { if (app.phase < 1) app.phase = Math.min(1, app.phase + dt * Math.max(0.55, Math.min(1.2, app.manual ?? autoRate()))); if (deep && !M.gatesOn) app.seek(M.x.cycle_count()); measure(0, dt); return; }
  if (M.exited !== null) { app.running = false; buttons(); return; }
  if (deep && r < 400) {
    if (!M.gatesOn) app.acc = Math.max(app.acc, 1); // start with one real clock, so the wires have values
    app.acc += dt * r;
    if (app.acc >= 1) { const n = Math.min(12, Math.floor(app.acc)); app.acc -= n; M.x.use_gates(1); if (n > 1) M.x.run(n - 1); if (!(M.refresh() && M.hit && n > 1)) M.x.run(1); M.refresh(); W.readNets(); follow(r < 30); measure(n, dt); stopOnHit(); } else measure(0, dt);
    app.phase = r > 20 || calm.matches ? 1 : Math.min(1, app.acc / 0.8);
    return;
  }
  if (r < 60) { // slow, one instruction at a time to watch
    app.acc += dt * r; let n = 0;
    if (M.gatesOn) M.x.use_gates(0);
    while (app.acc >= 1 && n < 8) { app.acc -= 1; n++; const c = M.x.cycle_count(); M.x.step_instruction(); M.refresh(); if (M.pin(9)) break; n += 0 * c; }
    if (n) { follow(true); if (atBreak()) stop(); } measure(n, dt); app.phase = 1; return;
  }
  if (M.gatesOn) M.x.use_gates(0);
  app.acc += Math.min(dt, 0.05) * r;
  const want = Math.floor(app.acc); app.acc -= want;
  let left = Math.min(want, 700000); const t = performance.now(); let done = 0;
  while (left > 0 && performance.now() - t < 13) { const k = Math.min(left, 40000), g = M.x.run(k); done += g; left -= k; if (g < k) break; }
  M.refresh(); measure(done, dt); stopOnHit();
  app.phase = 1;
  if (deep && app.running && ++app.tick % 6 === 0) { M.x.use_gates(1); M.x.run(1); M.refresh(); W.readNets(); M.x.use_gates(0); }
  follow(false);
}
const atBreak = () => app.breaks.size && M.reg('ex_valid') && [...app.breaks].some(k => app.addresses(k >> 24, k & 0xffffff)[0] === M.reg('ex_pc'));
function stop() { app.pause(); follow(true); app.stopped = 'Stopped at your breakpoint.'; }
function stopOnHit() { if (M.hit && app.breaks.size) { app.seek(M.x.cycle_count()); stop(); if (W.goal < 0.5) app.go(1); } }
function measure(n, dt) { const k = 1 - Math.exp(-dt * 2); app.measured += (n / Math.max(dt, 1e-3) - app.measured) * k; }
/// Move the lit line and the lit instruction to where the machine is.
function follow(hard) {
  if (!M.reg('ex_valid') || !hard) return;
  const pc = M.reg('ex_pc');
  if (pc !== W.focusPc) { const d = (pc - W.focusPc) >> 2; W.roll = calm.matches ? 0 : Math.max(-3, Math.min(3, d)); W.focusPc = pc; }
  const p = M.owner(pc, M.x.user_pc()); if (p && !W.held) W.focusLine = p;
  app.stopped = null;
}
function heat() { const h = M.heat(), m = new Map(); for (const [a, p] of M.lineAt) { const v = h[a >> 2]; if (v) m.set(p, (m.get(p) || 0) + v); } W.heatLine = m; }

// ---------------------------------------------------------------- words on the page
function buttons() {
  $('#run').textContent = app.running ? 'Pause' : M?.exited != null ? 'Restart' : 'Run';
  const u = unit(); $('#step').textContent = 'Step'; $('#back').textContent = 'Back'; $('#step').title = `Step one ${u}`; $('#step').setAttribute('aria-label', `Step one ${u}`); $('#back').setAttribute('aria-label', `Back one ${u}`); $('#back').title = `Back one ${u}`;
}
const speedText = r => innerWidth <= 760 ? (r >= 1e6 ? (r / 1e6).toFixed(1) + ' MHz' : r >= 1000 ? (r / 1000).toFixed(1) + ' kHz' : r >= 10 ? r.toFixed(0) + ' Hz' : r.toFixed(1) + ' Hz') : r >= 1e6 ? `${(r / 1e6).toFixed(1)} million ticks a second` : r >= 100 ? `${num(r)} ticks a second` : r >= 1.95 ? `${r.toFixed(0)} ticks a second` : `one tick every ${(1 / r).toFixed(1)} s`;
function note() {
  if (app.tour?.on) return;
  const real = $('#real'), l = Math.min(5, Math.max(0, Math.round(W.d))), h = $('#note h1'), p = $('#note p'), dive = $('#dive');
  let title = LEVELS[l], text = '', go = '';
  const live = !app.running || rate() < 60, src = f => f ? 'the library' : M.kind ? 'your program' : M.name + '.sea';
  if (M.pin(11)) text = 'The two simulators disagree, which should never happen. Open Inspect, then Time.';
  else if (M.exited !== null) text = M.exited === 1 || M.exited < 256 ? `The program finished with code ${M.exited}.` : `The program crashed: ${{ 2: 'not a real instruction', 4: 'load from an odd address', 5: 'load from memory that does not exist', 6: 'store to an odd address', 7: 'store to memory that does not exist', 0: 'jump to an odd address', 3: 'breakpoint instruction' }[M.exited - 256] || 'code ' + M.exited}. Look at Inspect to see where.`;
  else if (app.aim && W.d > 1.25) text = `Waiting for the machine to reach line ${app.aim.line} again.`;
  else if (l === 0) {
    if (W.picked) { const w = M.writer(...W.pixel), o = M.owner(w.pc, w.user), fn = o && M.func(M.pos(w.pc)?.file === 0 && !M.inHelper(w.pc) ? w.pc : w.user); text = o ? `Line ${o.line} of ${src(o.file)} drew this pixel${fn ? `, inside ${fn}` : ''}.` : 'Nothing has drawn this pixel yet.'; if (o) go = 'Go to that line'; }
    else { title = 'A whole computer you can look inside'; text = touch ? 'This picture is drawn by a program, on a processor made of 90,712 simulated transistors.' : M.name === 'trench' ? 'This game runs on a processor made of 90,712 simulated transistors. Space starts it, arrow keys steer.' : 'This runs on a processor made of 90,712 simulated transistors. Scroll over any dot to go inside.'; }
  } else if (l === 1) { const { file, line } = W.focusLine; const part = W.held && app.parts?.findLast(p => p.line <= line); text = (app.stopped ? app.stopped + ' ' : '') + (W.held ? (part && !file ? `You are reading ${part.name}. ${part.about}` : 'You are reading the program.') : !app.running ? `Line ${line} of ${src(file)} runs next.` : live ? `Line ${line} of ${src(file)} is running.` : `Line ${line} of ${src(file)}. Pink bars show the lines that do the most work.`); go = 'See its instructions'; }
  else if (l === 2) text = explain(M, W.focusPc);
  else if (l === 3) { const b = W.hotBlock; text = b ? `${BLOCKS[b][0]}. ${BLOCKS[b][1]}` : live && W.flips !== undefined ? `${num(W.flips)} of 9,182 gates changed their output in this clock. ${touch ? 'Tap' : 'Click'} a block to see what it does.` : 'Too fast to follow, so this shows one clock in many.'; if (b) go = 'Go inside'; }
  else if (M.gatesOn || W.flips !== undefined) {
    const f = cellFacts(W);
    if (l === 4) { title = f.name[0].toUpperCase() + f.name.slice(1); text = gateSentence(f); go = 'See its transistors'; }
    else { const n = M.cellNodes(f.c.i).after, on = f.k.tr.filter(t => n[t[1]] === (t[0] ? 0 : 1)).length; title = `Inside a ${f.name}`.replace('a A', 'an A').replace('a O', 'an O').replace('a X', 'an X'); text = `${f.k.tr.length} transistors, ${on} of them switched on. ${f.k.ff ? `It is holding ${f.out}.` : f.out ? 'The ones on top join the output to 1.8 volts, so it is 1.' : 'The ones below join the output to ground, so it is 0.'}`; }
  }
  if (h.textContent !== title) h.textContent = title; if (p.textContent !== text) p.textContent = text;
  dive.hidden = !go; if (go && dive.textContent !== go) dive.textContent = go;
  if (real.lastChild.data !== ' ' + REAL[l]) real.lastChild.data = ' ' + REAL[l];
  $('#tourgo').hidden = l !== 0 || !!W.picked;
  $('#wavebtn').hidden = l !== 5 || !$('#cell').hidden;
}
function waves(on) { $('#cell').hidden = !on; app.waveKey = ''; }
function chrome() {
  const d = W.d, deep = d > 2.45; document.body.classList.toggle('deep', deep); document.body.classList.toggle('game', d < 0.6);
  $('#ruler .lead').style.setProperty('--d', Math.min(5, Math.max(0, d)));
  const l = Math.round(Math.min(5, Math.max(0, d)));
  if (l !== app.level) { app.level = l; document.querySelectorAll('#ruler li').forEach((e, i) => { e.classList.toggle('here', i === l); e.firstChild.setAttribute('aria-current', i === l); }); if (l < 5) waves(false); app.layout(); W.free(); }
  showParts(l);
  const u = unit(); if (u !== app.unit) { app.unit = u; buttons(); }
  const mini = $('#mini'); mini.hidden = d < 0.75; if (!mini.hidden) mini.firstChild.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(M.picture()), 320, 240), 0, 0);
  $('#pad').hidden = !(touch && d < 0.5);
  const r = rate(); $('#hz').textContent = !app.running ? 'stopped' : speedText(r > 60 ? Math.min(app.measured, CLOCK) : r); $('#speed').value = toSlider(r); $('#auto').hidden = app.manual === null;
  document.body.style.setProperty('--bg', css(mix(W.bg, deep ? [0, 0, 0] : [1, 1, 1], deep ? 0.22 : 0.5)));
}

// ---------------------------------------------------------------- hands
let keys = 0; const since = {}, pad = new Set();
const send = () => { let b = keys; for (const p of pad) b |= p; W.buttons = b; M.x.set_buttons(b); };
const KEYS = { ArrowLeft: 1, ArrowRight: 2, ArrowUp: 4, ArrowDown: 8, ' ': 16, z: 16, x: 32, Enter: 64 };
function dive() {
  const l = Math.round(W.d);
  if (l === 0) { if (!W.picked) W.pixel = [160, 120]; aimPixel(); app.go(1); }
  else if (l === 3 && W.hotBlock) { const b = M.chip.blocks.find(b => b.name === W.hotBlock); W.selectCell(W.nearest(b.x + b.w / 2, -b.y - b.h / 2)); W.pan[4] = [...W.want[4]]; W.pan[5] = [...W.want[5]]; app.go(4); }
  else { if (l === 1) app.aimAt(W.focusLine.file, W.focusLine.line); app.go(Math.min(5, l + 1)); }
}
function aimPixel() { const w = M.writer(...W.pixel), o = M.owner(w.pc, w.user); if (o) { W.focusLine = o; W.want[1][1] = W.pan[1][1] = -o.line; if (rate() > 60) app.aimAt(o.file, o.line); } }
function pickPixel(x, y) { const p = W.pick(x, y, 0), px = Math.floor(p.x + 160), py = Math.floor(120 - p.y); if (px < 0 || py < 0 || px > 319 || py > 239) return false; W.pixel = [px, py]; return true; }
function deeper(k, x, y) {
  const was = W.goal;
  if (was < 0.35 && k > 0 && W.d < 0.35 && x !== undefined) { if (pickPixel(x, y)) aimPixel(); }
  if (was < 4.5 && was > 2.6 && k > 0 && x !== undefined) { // zoom towards what is under the pointer
    const p = W.pick(x, y, 3), c = W.nearest(p.x, p.y); if (c && W.d > 2.7) { const f = Math.min(1, k * 2.4); if (W.goal < 3.4) { W.selectCell(c, true); } else { W.want[4][0] += (p.x - W.want[4][0]) * f; W.want[4][1] += (p.y - W.want[4][1]) * f; W.focusCell = W.nearest(W.want[4][0], W.want[4][1]); W.want[5] = [W.focusCell.x, W.focusCell.y]; } }
  }
  W.go(W.goal + k); W.settled = performance.now();
}
function tap(x, y) {
  const l = Math.round(W.d);
  app.stopped = null;
  if (l === 0) { const o = [...W.pixel], had = W.picked; if (!pickPixel(x, y)) { W.picked = false; return; } W.picked = true; if (had && Math.hypot(o[0] - W.pixel[0], o[1] - W.pixel[1]) < 4) dive(); }
  else if (l === 1) { const p = W.pick(x, y, 1), n = Math.round(-p.y), f = W.focusLine.file; if (n < 1 || n > W.sheet(f).length) return; if (p.x < 1.9) app.toggleBreak(f, n); else if (n === W.focusLine.line) dive(); else { W.focusLine = { file: f, line: n }; app.pauseFollow = true; } }
  else if (l === 2) app.go(3);
  else if (l === 3) { const p = W.pick(x, y, 3), b = M.chip.blocks.find(b => p.x >= b.x && p.x <= b.x + b.w && -p.y >= b.y && -p.y <= b.y + b.h); if (b && b.name === W.hotBlock) dive(); else W.hotBlock = b?.name; }
  else { const p = W.pick(x, y, 3), c = W.nearest(p.x, p.y); if (c === W.focusCell && l === 4) dive(); else W.selectCell(c); app.waveKey = ''; }
}
function hands() {
  addEventListener('pointerdown', () => document.body.classList.remove('tabbing'), true);
  const v = $('#view'), pts = new Map(); let moved = 0, span = 0;
  v.addEventListener('wheel', e => { e.preventDefault(); const k = (e.deltaMode ? e.deltaY * 30 : e.deltaY) * (e.ctrlKey ? -0.012 : 0.0016); if (e.shiftKey) return W.drag(0, -e.deltaY || -e.deltaX); deeper(Math.max(-0.35, Math.min(0.35, k)), e.clientX, e.clientY); }, { passive: false });
  v.addEventListener('pointerdown', e => { v.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 1) moved = 0; span = 0; });
  v.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse' && !calm.matches) W.mouse = [e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1];
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; moved += Math.hypot(dx, dy);
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) { const [a, b] = [...pts.values()], s = Math.hypot(a[0] - b[0], a[1] - b[1]); if (span) deeper(Math.log2(s / span) * 0.75, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); span = s; moved = 99; }
    else if (moved > 6) W.drag(dx, dy);
  });
  const up = e => { if (pts.delete(e.pointerId) && !pts.size && moved <= 6 && e.type === 'pointerup') tap(e.clientX, e.clientY); span = 0; };
  v.addEventListener('pointerup', up); v.addEventListener('pointercancel', up);
  const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || (e.target.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter'));
  addEventListener('keydown', e => {
    if (e.key === 'Tab') document.body.classList.add('tabbing');
    if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); if (e.key === 'PageDown') dive(); else app.go(Math.max(0, Math.round(W.goal) - 1)); return; }
    if (app.tour.on && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); return app.tour.show(app.tour.k + (e.key === 'ArrowRight' ? 1 : -1)); }
    if (e.key === 'Escape') { if (app.tour.on) return app.tour.end(); panel.open(null); return; }
    if (e.key === '.') return app.step(1); if (e.key === ',') return app.step(-1);
    const b = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (b) { e.preventDefault(); keys |= b; if (!e.repeat) since[b] = performance.now(); send(); }
    if (!e.repeat && app.running) { const c = e.key.length === 1 ? e.key.charCodeAt(0) : { Enter: 10, Backspace: 8 }[e.key]; if (c && c < 128) M.x.type_key(c); }
  });
  addEventListener('keyup', e => { const b = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (b) setTimeout(() => { keys &= ~b; send(); }, Math.max(0, 70 - (performance.now() - since[b]))); }); // a quick tap still lasts a few frames
  addEventListener('blur', () => { keys = 0; pad.clear(); send(); });
  document.querySelectorAll('#pad button').forEach(b => { const n = +b.dataset.b, set = on => { on ? pad.add(n) : pad.delete(n); b.classList.toggle('down', on); send(); }; b.onpointerdown = e => { e.preventDefault(); b.setPointerCapture(e.pointerId); set(true); }; b.onpointerup = b.onpointercancel = () => set(false); b.oncontextmenu = e => e.preventDefault(); });
  const ruler = $('#ruler'); let on = false;
  const slide = e => { const r = ruler.getBoundingClientRect(); const d = (e.clientY - r.top) / r.height * 6 - 0.5; if (W.goal < 0.3 && d >= 0.3) aimPixel(); if (W.goal < 1.5 && d >= 1.5 && !app.aim && app.running && rate() > 60) app.aimAt(W.focusLine.file, W.focusLine.line); W.go(Math.min(5, Math.max(0, d))); W.settled = performance.now(); };
  ruler.addEventListener('pointerdown', e => { if (e.target.tagName === 'BUTTON') { on = 'maybe'; return; } on = true; ruler.setPointerCapture(e.pointerId); slide(e); });
  ruler.addEventListener('pointermove', e => { if (on === 'maybe' && e.buttons && Math.abs(e.movementY) > 2) { on = true; ruler.setPointerCapture(e.pointerId); } if (on === true) slide(e); });
  ruler.addEventListener('pointerup', () => { on = false; }); ruler.addEventListener('pointercancel', () => { on = false; });
  LEVELS.forEach((n, i) => ruler.querySelector('ol').append(el('li', { style: `--i:${i}` }, el('button', { textContent: n, 'aria-label': n, onclick: () => { if (W.goal < 0.5 && i > 0) aimPixel(); if (W.goal < 1.5 && i > 1 && app.running && rate() > 60) app.aimAt(W.focusLine.file, W.focusLine.line); app.go(i); } }))));
  $('#unhold').onclick = () => { W.held = false; const p = M.owner(M.reg('ex_pc'), M.x.user_pc()); if (p) W.focusLine = p; };
  $('#dive').onclick = dive; $('#mini').onclick = () => app.go(0); $('#wavebtn').onclick = () => waves(true); $('#cell .x').onclick = () => waves(false);
  $('#run').onclick = () => app.running ? app.pause() : app.resume(); $('#step').onclick = () => app.step(1); $('#back').onclick = () => app.step(-1);
  $('#speed').oninput = e => { app.manual = fromSlider(+e.target.value); app.acc = 0; }; $('#auto').onclick = () => { app.manual = null; app.acc = 0; };
  $('#program').onchange = e => { app.tour.end(); load(e.target.value); app.running = true; app.manual = null; buttons(); v.focus(); };
  new ResizeObserver(() => app.layout()).observe($('#foot'));
  addEventListener('resize', () => { W.resize(); app.layout(); buttons(); });
}

// ---------------------------------------------------------------- every frame
let last = 0, pace = 0.016, frames = 0, trial = null;
function frame(t) {
  requestAnimationFrame(frame);
  if (app.log) app.log.push(Math.round(performance.now()));
  const raw = (t - last) / 1000, dt = Math.min(0.1, raw || 0.016); last = t;
  advance(dt);
  app.furthest = Math.max(app.furthest, M.x.cycle_count());
  if (W.settled && t - W.settled > 260) { const n = Math.round(W.goal); if (Math.abs(W.goal - n) < 0.33) W.go(n); W.settled = null; }
  if (W.d > 0.4 && W.d < 2.4 && t - (app.heatAt || 0) > 400) { app.heatAt = t; heat(); }
  shared.phase.value = app.phase; shared.time.value = t / 1000;
  W.update(dt, t);
  chrome(); if (++frames % 5 === 0 || app.level !== app.noted) { note(); app.noted = app.level; }
  if (panel.mode) panel.tick();
  if (!$('#cell').hidden && W.flips !== undefined) { const k = `${W.focusCell.i} ${M.x.cycle_count()}`; if (k !== app.waveKey) { app.waveKey = k; app.wave = null; } drawWaves(app, W, M, $('#cell')); }
  // On a slow screen, draw fewer pixels before dropping frames.
  if (raw < 0.2) pace += (raw - pace) * 0.03;
  if (trial !== 'done' && frames % 120 === 0) {
    if (trial && pace > trial.pace * 0.88) { W.ratio = trial.ratio; W.resize(); trial = 'done'; W.glow.on = true; } // it did not help, so the limit is elsewhere
    else if (pace > 0.021 && W.ratio > 0.8) { trial = { pace, ratio: W.ratio }; if (pace > 0.036) W.glow.on = false; W.ratio *= 0.8; W.resize(); } else trial = null;
  }
}

(async () => {
  try {
    M = app.M = await loadMachine();
    const [atlas] = await Promise.all([makeAtlas(), ...PROGRAMS.map(async ([n]) => { app.files[n] = (await (await fetch(`./programs/${n}.sea`)).text()).replace(/\r/g, '').trimEnd(); })]);
    app.starter = app.files.yours;
    try { app.draft = JSON.parse(localStorage.getItem('fathom.draft')); } catch { /* an old draft that no longer reads */ }
    if (typeof app.draft?.source !== 'string') app.draft = { source: app.starter, kind: 0 };
    W = app.W = new World($('#view'), M, atlas);
    $('#program').append(...PROGRAMS.map(([v, n]) => el('option', { value: v, textContent: n })));
    panel = app.panel = new Panel(app); app.tour = new Tour(app); hands(); load('trench'); app.layout(); W.inset = { ...W.insetGoal }; W.free();
    app.go(0); W.d = calm.matches ? 0 : 0; buttons();
    requestAnimationFrame(t => { last = t; frame(t); $('#load').classList.add('gone'); app.t2 = performance.now(); }); app.t1 = performance.now(); app.log = [];
  } catch (e) { $('#load p').textContent = `The computer could not start: ${e.message}`; throw e; }
})();
