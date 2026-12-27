// The story for a first visit: follow one dot of the submarine from the picture down to the switches.
// Everything it says is read from the machine, which is stopped on the instruction that stores that very dot.
import { operand, cellFacts, gateSentence } from './explain.js';
const $ = s => document.querySelector(s), FRAME = 210000, VIDEO = 0x10000000;

export class Tour {
  constructor(app) {
    this.app = app; this.on = false; this.k = 0;
    $('#tourgo').onclick = () => this.start(); $('#tnext').onclick = () => this.show(this.k + 1);
    $('#tback').onclick = () => this.show(this.k - 1); $('#tend').onclick = () => this.end();
  }
  start() {
    const { app } = this, { M } = app;
    app.panel.open(null);
    if (M.name !== 'trench') app.actions.scene('trench'); else app.restart();
    M.x.run(24 * FRAME); M.refresh();
    if (!this.findDot()) { app.resume(); return; }
    app.pause(); app.aim = null; app.manual = null;
    this.on = true; document.body.classList.add('tour'); $('#note .bar').hidden = $('#tourkeys').hidden = false; $('#tourgo').hidden = $('#dive').hidden = $('#wavebtn').hidden = true;
    $('#note .bar').replaceChildren(...this.steps().map(() => document.createElement('i')));
    this.show(0);
  }
  /// Choose an orange dot near the middle of the submarine, then stop the machine as it stores that dot.
  findDot() {
    const { M, W } = this.app, px = M.picture(), orange = [];
    for (let y = 120; y < 239; y++) for (let x = 0; x < 320; x++) { const o = 4 * (y * 320 + x); if (px[o] > 190 && px[o + 1] > 70 && px[o + 1] < 160 && px[o + 2] < 90 && M.func(M.writer(x, y).user) === 'art') orange.push([x, y]); }
    if (!orange.length) return false;
    const mean = i => orange.reduce((a, p) => a + p[i], 0) / orange.length, mx = mean(0), my = mean(1);
    const far = p => Math.hypot(p[0] - mx, p[1] - my), [x, y] = orange.reduce((a, b) => far(b) < far(a) ? b : a);
    const pc = M.writer(x, y).pc, w = M.word(pc), r1 = w >>> 15 & 31, r2 = w >>> 20 & 31, imm = (w >> 25 << 5) | (w >>> 7 & 31);
    let found = false;
    M.x.use_gates(0); M.x.clear_breaks(); M.x.set_break(pc, 1);
    for (let left = 6 * FRAME, n = 0; left > 0 && n < 20000 && !found; n++) {
      left -= Math.max(1, M.x.run(left)); M.refresh();
      if (!M.hit) break;
      const base = operand(M, r1) | 0, at = (base + imm) >>> 0, v = operand(M, r2) & 255;
      if (M.reg('ex_pc') === pc && at >= VIDEO && at < VIDEO + 0x40000 && (at - VIDEO) % 0x20000 === y * 320 + x && v === 41) { found = true; this.dot = { x, y, v, at, base, imm }; }
      else M.x.step_instruction();
    }
    M.x.clear_breaks(); M.refresh();
    if (!found) return false;
    W.pixel = [x, y]; W.focusPc = pc; W.held = false; W.focusLine = M.owner(pc, M.x.user_pc()); W.want[1][1] = W.pan[1][1] = -W.focusLine.line;
    return true;
  }
  steps() {
    const { app } = this, { W, M } = app, d = this.dot, hex = v => '0x' + v.toString(16);
    return [
      { go: 0, h: 'Follow one dot', p: 'This game looks like one moving picture. It is really 76,800 small dots. We will take the dot marked on the submarine and follow it down, until we reach the switches that made it.' },
      { go: 0.55, h: 'A dot is a number', p: `Here is the dot, very close: ${d.x} from the left, ${d.y} from the top. The computer does not know what a submarine is. For this dot it only keeps one number, ${d.v}, and ${d.v} means orange.` },
      { go: 1, h: 'A line of code chose it', p: `Somebody has to put ${d.v} there. This is the game's program, and the marked line does it. It goes along the picture of the submarine and draws one dot at a time. I stopped the computer just as it reaches our dot.` },
      { go: 2, h: 'The line becomes small steps', p: `A processor cannot read that line, so it is translated into tiny steps. The big row is one step: store ${d.v} in the memory place of our dot. The 32 tiles are that same step, as the processor gets it.` },
      { go: 3, h: 'The processor does the step', p: `This is the processor. The arithmetic unit is working out where the dot lives in memory: ${hex(d.base)} plus ${d.imm} is ${hex(d.at)}. Pink wires carry a 1 and blue wires carry a 0.`, do: () => { W.hotBlock = 'alu'; } },
      { go: 4, h: 'One gate gives one bit', p: () => { const f = cellFacts(W); return `That address is 32 ones and zeros. The gate with the white outline makes just one of them, bit ${this.bit}. ${gateSentence(f).replace(/^(An?) (.*?) in the .*?\. /, 'It is $1 $2. '.replace('$1', /^An/.test(gateSentence(f)) ? 'an' : 'a'))}`; }, do: () => this.gate() },
      { go: 5, h: 'A gate is a few switches', p: () => { const f = cellFacts(W), n = M.cellNodes(f.c.i).after, top = f.k.tr.filter(t => t[0] && n[t[1]] === 0).length, low = f.k.tr.filter(t => !t[0] && n[t[1]] === 1).length, are = v => v === 1 ? '1 is on' : `${v} are on`; return `This is the bottom. The gate is ${f.k.tr.length} transistors, and each is a switch. In the top row ${are(top)}, in the bottom row ${are(low)}. ${f.out ? 'The top row joins the output to 1.8 volts, and that is what a 1 is. The bottom row has a gap, so 0 volts cannot reach it' : 'The bottom row joins the output to 0 volts, and that is what a 0 is'}.`; }, do: () => this.gate() },
      { go: 0, h: 'That was one dot', p: 'Switches make gates, gates make a processor, the processor follows steps, and the steps draw dots. Every dot on this screen is made that way. Now play it, or change a program and see what happens.', end: true },
    ];
  }
  gate() { const { M, W } = this.app; this.bit = 2; const c = M.driver.get(M.netId.get('u_alu.y[2]')); if (c && W.focusCell !== c) W.selectCell(c); }
  show(k) {
    const S = this.steps(); if (k < 0) return; if (k >= S.length) return this.end();
    const { app } = this, s = S[k]; this.k = k; app.W.hotBlock = null; app.W.picked = true;
    if (s.go >= 3 && !app.M.gatesOn) app.seek(app.M.x.cycle_count());
    s.do?.(); app.go(s.go);
    $('#note h1').textContent = s.h; const real = $('#real'), R = this.app.REAL[Math.min(5, Math.round(s.go))]; real.hidden = k === 0 || s.end || s.go === 0.55; real.lastChild.data = ' ' + R; $('#note p').textContent = typeof s.p === 'function' ? s.p() : s.p;
    $('#tnext').textContent = s.end ? 'Play the game' : k ? 'Next' : 'Start'; $('#tback').hidden = !k;
    $('#tend').textContent = s.end ? 'Change a program' : 'Leave'; $('#tend').onclick = () => { this.end(); if (s.end) app.panel.open('edit'); };
    [...$('#note .bar').children].forEach((e, i) => e.classList.toggle('on', i <= k));
    app.layout();
  }
  end(stay) {
    if (!this.on) return;
    const { app } = this; this.on = false; document.body.classList.remove('tour'); $('#note .bar').hidden = $('#tourkeys').hidden = true;
    $('#real').hidden = false; app.W.picked = false; app.W.hotBlock = null; if (!stay) app.go(0); app.resume(); app.layout(); $('#view').focus();
  }
}
