// The nested world. Each depth is a small place inside the one above it:
// a pixel holds the program, a line holds its instructions, an instruction holds the chip.
import * as THREE from 'three';
import { Boxes, shared, NET_W } from './boxes.js';
import { TextBatch } from './text.js';
import { Soft } from './soft.js';
import { Glow } from './glow.js';
import { makeFaces } from './faces.js';
import { buildTransistors, animateCharge } from './transistors.js';
import { ABI } from './machine.js';
import { operand } from './explain.js';
import { DEEP, INK, MUTED, LIVE, SEA, SAND, PALE, FOG, PAPER, mix, smooth, hex } from './theme.js';

const FRAME = [0, 1, 2, 3, 3, 3], SCALE = [1, 1 / 40, 1 / 22, 1 / 170];
const TILT = [0.13, 0.04, 0.22, 0.5, 0.5, 0.5], YAW = [0, 0, -0.03, -0.05, -0.05, -0.1];
const VIEW = 10, FOV = 26, DIST = VIEW / 2 / Math.tan(FOV * Math.PI / 360);
export const BLOCKS = {
  fetch: ['Fetch', 'Holds the program counter and picks the next address.'], if_id: ['Fetch to Decode register', 'Keeps the fetched instruction for one clock.'],
  decoder: ['Decoder', 'Turns the 32 bits into control signals.'], hazard: ['Hazard check', 'Makes an instruction wait one clock when a load is not ready.'],
  id_ex: ['Decode to Execute register', 'Keeps the operands and control signals.'], forward: ['Forwarding', 'Passes a fresh result straight back to the next instruction.'],
  alu: ['Arithmetic unit', 'Adds, subtracts, compares, shifts, and does logic.'], branch: ['Branch unit', 'Decides whether to jump, and where to.'],
  control: ['Execute control', 'Chooses operands and handles traps.'], store_align: ['Store lanes', 'Puts bytes on the right part of the memory bus.'],
  csr: ['Control registers', 'Trap and interrupt state.'], ex_mem: ['Execute to Memory register', 'Keeps the result or address.'],
  load_align: ['Load lanes', 'Picks the right bytes out of a memory word.'], io: ['Devices', 'Timer, buttons, keyboard and screen page.'],
  mem_wb: ['Memory to Write-back register', 'Keeps the final value.'], regfile: ['Register file', '31 registers of 32 bits, made of flip-flops.'],
};
const TINT = { fetch: '#2c7a7b', if_id: '#8b98a0', decoder: '#4c7f3f', hazard: '#a8652a', id_ex: '#8b98a0', forward: '#7a5aa6', alu: '#b5472f', branch: '#b07a1f', control: '#3f6f9f', store_align: '#5f8f8a', csr: '#5a5f9e', ex_mem: '#8b98a0', load_align: '#5f8f8a', io: '#2f8a6a', mem_wb: '#8b98a0', regfile: '#2f5f86' };
for (const k in TINT) TINT[k] = hex(TINT[k]);
export const STAGES = [['Fetch', 'fetch'], ['Decode', 'decoder'], ['Execute', 'alu'], ['Memory', 'io'], ['Write back', 'mem_wb']];

export class World {
  constructor(canvas, M, atlas) {
    this.M = M;
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.LinearSRGBColorSpace; // colours are picked for the screen, so leave them alone
    this.ratio = Math.min(2, devicePixelRatio);
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(FOV, 1, 0.5, 400);
    this.g = [0, 1, 2, 3].map(() => { const g = new THREE.Group(); this.scene.add(g); return g; });
    this.d = 0; this.goal = 0; this.inset = { l: 0, r: 0, t: 0, b: 0 }; this.mouse = [0, 0]; this.sway = [0, 0];
    this.pixel = [160, 120];
    this.pan = [[0, -66], [19, 0], [11.4, -1.4], [M.chip.width / 2, -M.chip.height / 2 + 7], [0, 0], [0, 0]];
    this.want = this.pan.map(p => [...p]);
    this.focusLine = { file: 0, line: 1 }; this.focusPc = 0; this.roll = 0;
    this.atlas = atlas;
    this.buildGame(); this.buildProgram(); this.buildInstructions(); this.buildChip();
    this.selectCell(this.defaultCell(), true);
    this.glow = new Glow(this.r, this.scene, this.cam);
    this.resize(); this.centre(0); this.pan[0] = [...this.want[0]];
  }
  text(k, max) { const t = new TextBatch(this.atlas, max); this.g[k].add(t.mesh); return t; }
  boxes(k, max, o) { const b = new Boxes(max, o); this.g[k].add(b.mesh); return b; }

  // ---------------------------------------------------------------- camera
  size(i) { const slim = this.aspect < 0.85; return slim && i < 4 ? [[344, 330], [25, 25], [31, 16], [this.M.chip.width + 3, this.M.chip.height + 33]][i] : [[470, 408], [48, 27], [32.5, 16], [this.M.chip.width + 9, this.M.chip.height + 33], [7, 6.6], [Math.max(1.35, (this.wide || 0) * 1.2), 1.42]][i]; }
  height(i) { const [w, h] = this.size(i); return Math.max(h, w / this.aspect); }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.r.setPixelRatio(this.ratio); this.r.setSize(w, h, false);
    this.w = w; this.h = h; this.glow.size(w, h, this.ratio); this.free();
  }
  free() {
    const { l, r, t, b } = this.inset, fw = Math.max(120, this.w - l - r), fh = Math.max(120, this.h - t - b);
    this.aspect = fw / fh; this.fh = fh;
    this.cam.aspect = this.w / this.h;
    // The view height belongs to the free area; the rest of the window sees more.
    this.cam.fov = 2 * Math.atan(Math.tan(FOV * Math.PI / 360) * this.h / fh) * 180 / Math.PI;
    this.cam.setViewOffset(this.w, this.h, (r - l) / 2, (b - t) / 2, this.w, this.h);
  }
  setInset(o) { this.insetGoal = { ...this.inset, ...o }; }
  go(d) { this.goal = Math.min(5.55, Math.max(-0.12, d)); }
  anchor(f) {
    if (f === 0) return [this.pixel[0] - 159.5, 119.5 - this.pixel[1]];
    if (f === 1) return [this.want[1][0], this.pan[1][1]];
    return [12.8, -2.2];
  }
  place() {
    const i = Math.min(4, Math.max(0, Math.floor(this.d))), t = this.d - i;
    const prod = f => SCALE.slice(1, f + 1).reduce((a, b) => a * b, 1), lg = k => Math.log(this.height(k) * prod(FRAME[k]));
    const f = FRAME[i], same = FRAME[i + 1] === f;
    const H = Math.exp(lg(i) + (lg(i + 1) - lg(i)) * t) / prod(f);
    const p = this.pan[i], a = same ? this.pan[i + 1] : this.anchor(f);
    const k = H / this.height(i) * (1 - smooth(0, 1, t));
    const c = [a[0] - (a[0] - p[0]) * k, a[1] - (a[1] - p[1]) * k];
    this.frame = f; this.H = H; this.c = c;
    this.alpha = [0, 0, 0, 0];
    this.view = [];
    const put = (fr, h, cc, al) => { const g = this.g[fr], s = VIEW / h; g.visible = al > 0.004; g.scale.setScalar(s); g.position.set(-cc[0] * s, -cc[1] * s, 0); this.alpha[fr] = al; this.view[fr] = { H: h, c: cc }; };
    for (const g of this.g) g.visible = false;
    if (same || t <= 0) put(f, H, c, 1);
    else {
      put(f, H, c, 1 - smooth(0.62, 0.9, t));
      const s = SCALE[f + 1], q = this.pan[i + 1];
      put(f + 1, H / s, [q[0] + (c[0] - a[0]) / s, q[1] + (c[1] - a[1]) / s], smooth(0.5, 0.82, t));
    }
    const L = (A) => A[i] + (A[i + 1] - A[i]) * smooth(0, 1, Math.min(1, t));
    const tilt = L(TILT) + this.sway[1] * 0.07, yaw = L(YAW) + this.sway[0] * 0.09;
    this.cam.position.set(Math.sin(yaw) * Math.cos(tilt) * DIST, -Math.sin(tilt) * DIST, Math.cos(yaw) * Math.cos(tilt) * DIST);
    this.cam.up.set(0, 1, 0); this.cam.lookAt(0, 0, 0); this.cam.updateMatrixWorld(); this.cam.updateProjectionMatrix();
    const j = Math.min(5, Math.max(0, this.d)), j0 = Math.min(4, Math.floor(j));
    this.bg = mix(DEEP[j0], DEEP[j0 + 1], smooth(0.4, 0.9, j - j0));
    this.scene.background = (this.scene.background || new THREE.Color()).setRGB(...this.bg);
  }
  /// Window position -> place in the frame that fills the view.
  pick(px, py, f = this.view[this.frame + 1] && this.alpha[this.frame + 1] > 0.5 ? this.frame + 1 : this.frame) {
    const v = new THREE.Vector2(px / this.w * 2 - 1, 1 - py / this.h * 2), rc = new THREE.Raycaster();
    rc.setFromCamera(v, this.cam);
    const o = rc.ray.origin, q = rc.ray.direction, k = -o.z / q.z, g = this.g[f];
    return { f, x: (o.x + q.x * k - g.position.x) / g.scale.x, y: (o.y + q.y * k - g.position.y) / g.scale.x };
  }
  drag(dx, dy) {
    const i = Math.min(5, Math.max(0, Math.round(this.d))); // move the stop we are nearest
    const v = this.view[FRAME[i]]; if (!v) return;
    const u = v.H / this.fh;
    this.want[i][0] -= dx * u; this.want[i][1] += dy * u / Math.cos(TILT[i]);
    this.pan[i] = [...this.want[i]];
    this.touched = performance.now();
    if (i === 1) { this.held = true; this.want[1][1] = this.pan[1][1] = Math.min(-1, Math.max(-this.sheet(this.focusLine.file).length, this.want[1][1])); }
    if (i === 1) this.side = Math.min(30, Math.max(0, (this.side || 0) - dx * u));
    if (i === 3) { this.want[3][0] = Math.min(this.M.chip.width, Math.max(0, this.want[3][0])); this.want[3][1] = Math.min(8, Math.max(-this.M.chip.height, this.want[3][1])); }
    if (i >= 4) { const c = this.nearest(this.want[i][0], this.want[i][1]); if (c) this.focusCell = c; this.want[9 - i] = [...this.want[i]]; this.pan[9 - i] = [...this.want[i]]; }
  }
  centre(i) { this.want[i] = i === 0 ? [0, this.aspect < 0.85 ? -26 : -66] : i === 2 ? [11.4, -1.4] : [this.M.chip.width / 2, -this.M.chip.height / 2 + 7]; }

  // ---------------------------------------------------------------- 0: the computer and its screen
  buildGame() {
    const tex = this.screen = new THREE.DataTexture(new Uint8Array(320 * 240 * 4), 320, 240, THREE.RGBAFormat);
    tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
    this.screenMat = new THREE.ShaderMaterial({
      transparent: true, uniforms: { map: { value: tex }, alpha: { value: 1 } },
      vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D map; uniform float alpha; varying vec2 u;
        void main() { vec2 size = vec2(320.0, 240.0), p = vec2(u.x, 1.0 - u.y) * size, w = fwidth(p);
          vec2 e = clamp(w, 1e-5, 1.0), q = fract(p); // blend only across the last screen pixel of each edge
          vec2 s = floor(p) + clamp(q / e, 0.0, 0.5) + clamp((q - 1.0) / e + 0.5, 0.0, 0.5);
          vec3 c = texture2D(map, s / size).rgb;
          float near = smoothstep(0.016, 0.007, max(w.x, w.y));    // very close, each pixel shows its three lamps
          vec2 f = fract(p); float grid = smoothstep(0.14, 0.05, max(w.x, w.y)), gap = smoothstep(0.0, 0.04 + w.x, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
          float third = floor(f.x * 3.0); vec3 lamp = vec3(third == 0.0, third == 1.0, third == 2.0);
          vec3 z = c * (0.45 + 1.1 * lamp) * (0.55 + 0.45 * gap);
          c *= mix(1.0, 0.8 + 0.2 * gap, grid);
          gl_FragColor = vec4(mix(c, z, near * 0.75), alpha); }`,
    });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(320, 240), this.screenMat);
    q.renderOrder = 1;
    const soft = this.gameSoft = new Soft(60), glow = this.gameGlow = new Soft(4, true);
    soft.begin(); const shade = (x, y, z, w, h, blur, a) => soft.add(x, y, z, w, h, blur, [0.01, 0.05, 0.07], a);
    const b = this.gameBoxes = this.boxes(0, 1400), t = this.gameText = this.text(0, 700);
    b.begin(); t.begin();
    const alu = hex('#c9d2d6'), black = hex('#12171a'), board = hex('#0f4a44'), copper = hex('#1b655b'), gold = hex('#dcb862'), chip = hex('#1a2024'), silk = hex('#cfe5df'), steel = hex('#aeb9be'), pcb = hex('#1f6b3a');
    const P = -17.4; // the surface of the board
    // the board and the desk under it
    shade(0, -66, -24, 500, 420, 30, 0.55);
    b.add(0, -66, -20.2, 480, 400, 5, board, { metal: 0.1 });
    for (const x of [-229, 229]) for (const y of [122, -254]) { b.add(x, y, P, 13, 13, 0.8, gold, { metal: 1 }); b.add(x, y, P + 0.5, 6.5, 6.5, 0.5, black); }
    // the screen stands above the board
    shade(0, -6, P + 0.2, 344, 262, 13, 0.75);
    for (const [x, y, w, h] of [[0, 124, 336, 8], [0, -124, 336, 8], [-164, 0, 8, 240], [164, 0, 8, 240]]) b.add(x, y, 0, w, h, 14, alu, { metal: 0.8 });
    b.add(0, 0, -9, 336, 256, 14, black, { metal: 0.3 });
    // small parts: resistors and capacitors, in rows beside the chips they serve
    const small = (x, y, tall, c) => { const [w, h] = tall ? [3.4, 6.6] : [6.6, 3.4]; b.add(x, y, P + 1, w, h, 2.2, c, { metal: 0.1 }); for (const s of [-1, 1]) b.add(x + (tall ? 0 : s * 2.7), y + (tall ? s * 2.7 : 0), P + 1.05, tall ? 3.6 : 1.4, tall ? 1.4 : 3.6, 2.3, steel, { metal: 0.9 }); };
    const tan = hex('#b08d62'), ink = hex('#20262a');
    for (let n = 0; n < 7; n++) { small(-55 + n * 9, -247, true, n % 3 ? tan : ink); small(116 + n * 8, -247, true, n % 2 ? tan : ink); }
    for (let n = 0; n < 4; n++) small(-213, -166 - n * 8, false, tan);
    // the processor: green carrier, metal lid
    const cx = -150, cy = -195;
    shade(cx, cy - 3, P + 0.2, 84, 80, 7, 0.7);
    b.add(cx, cy, P + 1.6, 82, 78, 3.2, pcb, { metal: 0.1 });
    for (let n = 0; n < 20; n++) for (const s of [-1, 1]) { b.add(cx - 37.05 + n * 3.9, cy + s * 36.6, P + 3.3, 2.1, 3, 0.4, gold, { metal: 1 }); if (n < 18) b.add(cx + s * 38.6, cy - 33.2 + n * 3.9, P + 3.3, 3, 2.1, 0.4, gold, { metal: 1 }); }
    b.add(cx, cy, P + 5, 66, 62, 5, steel, { metal: 0.85 }); b.add(cx, cy, P + 8, 56, 52, 2, alu, { metal: 0.9 });
    t.add('Plumb', cx, cy + 3, P + 9.2, 15, INK, { align: 0.5 }); t.add('32-bit processor', cx, cy - 9, P + 9.2, 5.6, INK, { align: 0.5 });
    // memory: four chips on a stick
    shade(-28, -193, P + 0.2, 106, 48, 6, 0.65);
    b.add(-28, -192, P + 1.4, 106, 48, 2.6, pcb, { metal: 0.1 });
    for (let n = 0; n < 4; n++) { b.add(-67 + n * 26, -188, P + 4.4, 21, 30, 4, chip, { metal: 0.2 }); b.add(-75 + n * 26, -176, P + 6.45, 1.8, 1.8, 0.2, steel); }
    for (let n = 0; n < 34; n++) b.add(-78.8 + n * 3.08, -212, P + 2.8, 1.9, 6, 0.5, gold, { metal: 1 });
    // the video circuit and its ribbon to the screen
    shade(76, -197, P + 0.2, 52, 52, 6, 0.65);
    b.add(76, -195, P + 3, 48, 48, 6, chip, { metal: 0.2 });
    for (let n = 0; n < 14; n++) for (const s of [-1, 1]) { b.add(55.8 + n * 3.1, -195 + s * 26.4, P + 0.6, 1.5, 5, 1.2, steel, { metal: 0.9 }); b.add(76 + s * 26.4, -215.2 + n * 3.1, P + 0.6, 5, 1.5, 1.2, steel, { metal: 0.9 }); }
    t.add('Video', 76, -198, P + 6.2, 10, PAPER, { align: 0.5 });
    // the crystal that makes the clock
    shade(-205, -213, P + 0.2, 13, 26, 4, 0.6); b.add(-206, -211, P + 3.5, 12, 25, 7, steel, { metal: 0.95 });
    // names printed on the board
    const label = (s, x, y, size = 7) => t.add(s, x, y, P + 0.3, size, silk, { align: 0.5 });
    label('Processor', cx, -246.5); label('Memory, 128 KB', -28, -226); label('Graphics', 76, -236); label('Clock', -206, -233, 6); label('Controls', 172, -228);
    for (const [x, y, w, h] of [[cx, cy, 90, 86], [-28, -192, 113, 55], [76, -195, 62, 62], [172, -188, 86, 66]]) for (const s of [-1, 1]) { b.add(x, y + s * h / 2, P, w, 0.5, 0.1, silk); b.add(x + s * w / 2, y, P, 0.5, h, 0.1, silk); }
    b.end(); t.end(); soft.end();
    b.mesh.renderOrder = 0; soft.mesh.renderOrder = -1; soft.mat.depthTest = true; glow.mesh.renderOrder = 0;
    // copper that carries this machine's own numbers, and controls that light when pressed
    this.gameLive = this.boxes(0, 420); this.copper = copper;
    this.g[0].add(q, soft.mesh, glow.mesh);
    this.mark = this.boxes(0, 4, { depthWrite: false }); this.mark.mesh.renderOrder = 3;
  }
  drawGame() {
    const M = this.M, px = M.picture();
    this.screen.image.data.set(px); this.screen.needsUpdate = true;
    const mean = [0, 0, 0]; for (let i = 0; i < 300; i++) { const o = (i * 1021 % 76800) * 4; for (let k = 0; k < 3; k++) mean[k] += px[o + k] / 76500; }
    const g = this.gameGlow.begin(); g.add(0, -20, -17, 330, 250, 46, mean, 0.8); g.end();
    // Wires: the address the processor asks for, the word it works on, and the pixels on their way out.
    const b = this.gameLive.begin(), P = -17.3, bit = (v, i) => ({ live: 0.8, was: v >>> i & 1, now: v >>> i & 1, metal: 0.5 });
    const pc = M.reg('pc'), word = M.reg('mem_result'), at = M.x.cycle_count() * 5 % 76800 | 0;
    for (let i = 0; i < 16; i++) { b.add(-95, -174 - i * 2.35, P, 25, 1.1, 0.3, this.copper, bit(pc, i + 2)); b.add(37, -174 - i * 2.35, P, 19, 1.1, 0.3, this.copper, bit(word, i)); }
    for (let i = 0; i < 24; i++) b.add(56 + i * 1.75, -150, P, 0.95, 38, 0.3, this.copper, bit(px[at * 4 + (i >> 3)], i & 7));
    const k = this.buttons || 0, key = (x, y, m) => { const on = k & m ? 1 : 0; b.add(x, y, -14.6, 15, 15, 4, [0.62, 0.68, 0.7], { metal: 0.7 }); b.add(x, y, -11.6 - on * 1.6, 12, 12, 5, [0.1, 0.13, 0.15], { live: on, was: on, now: on }); };
    key(150, -176, 4); key(150, -204, 8); key(136, -190, 1); key(164, -190, 2); key(196, -182, 16); key(196, -202, 64);
    b.end();
  }
  markPixel() {
    const [x, y] = this.anchor(0), H = this.view[0].H, th = H * 0.0022, s = Math.max(1, H * 0.016) + th;
    const m = this.mark.begin(), k = this.picked || this.d > 0.15 ? 1 : 0;
    if (k) for (const [dx, dy, w, h] of [[0, s / 2, s + th, th], [0, -s / 2, s + th, th], [-s / 2, 0, th, s], [s / 2, 0, th, s]]) m.add(x + dx, y + dy, 0.01, w, h, 0.01, LIVE);
    m.end();
  }

  // ---------------------------------------------------------------- 1: the program
  buildProgram() { this.progText = this.text(1, 9000); this.progBoxes = this.boxes(1, 260, { depthWrite: false }); this.progBoxes.mesh.renderOrder = 2; this.heatLine = new Map(); }
  sheet(file) { return file === 1 ? this.M.library : this.M.source; }
  drawProgram() {
    const v = this.view[1], t = this.progText.begin(), b = this.progBoxes.begin();
    const { file, line } = this.focusLine, src = this.sheet(file), half = Math.min(46, v.H * this.h / this.fh / 2 + 2);
    const from = Math.max(1, Math.floor(-v.c[1] - half)), to = Math.min(src.length, Math.ceil(-v.c[1] + half));
    const bps = this.breakLines || new Set(), room = Math.max(40, v.c[0] + v.H * this.aspect / 2 - 4) - 2.4 - (this.aspect < 0.85 ? 0 : 1);
    let peak = 0.0001; for (const [k, h] of this.heatLine) if (k >> 24 === file && h > peak) peak = h;
    for (let n = from; n <= to; n++) {
      const y = -n, hot = Math.sqrt((this.heatLine.get(file << 24 | n) || 0) / peak);
      if (hot > 0.03) b.add(-1.2 - hot * 2.2, y, -0.04, hot * 4.4, 0.72, 0.02, mix(this.bg, LIVE, 0.22 + 0.6 * hot));
      if (n === line) b.add(24, y, -0.06, 49, 1, 0.02, mix(this.bg, LIVE, 0.16));
      if (bps.has(file << 24 | n)) b.add(-0.55, y, 0.02, 0.5, 0.5, 0.2, LIVE);
      t.add(String(n), 1.6, y - 0.18, 0, 0.5, n === line ? LIVE : FOG, { font: 0, align: 1 });
      const size = 0.62 * Math.min(1, room / Math.max(1, t.width(src[n - 1], 0.62, 0))); // a very long line is drawn smaller, never cut
      let x = 2.4;
      for (const [s, c] of colour(src[n - 1])) x = t.add(s, x, y - 0.2, 0, size, c, { font: 0 });
    }
    t.end(); b.end();
  }

  // ---------------------------------------------------------------- 2: instructions
  buildInstructions() { this.insText = this.text(2, 3000); this.insBoxes = this.boxes(2, 200); this.insBoxes.mesh.renderOrder = 2; }
  drawInstructions() {
    const M = this.M, t = this.insText.begin(), b = this.insBoxes.begin(), H = this.view[2].H, row0 = this.focusPc >> 2, off = this.roll;
    const rows = Math.min(24, Math.ceil(H * this.h / this.fh / 2) + 2), here = M.pos(this.focusPc);
    const inPipe = this.pipePcs();
    for (let k = -rows; k <= rows; k++) {
      const pc = (row0 + k) * 4;
      if (pc < 0 || pc >= (M.program?.text || 0)) continue;
      const y = -(k + off) * 1.05 - (k > 0 ? 5.1 : 0) + (k === 0 ? 0 : k < 0 ? 0.5 : 0);
      const w = M.word(pc), big = k === 0, p = M.pos(pc), mine = p && here && p.line === here.line && p.file === here.file;
      const c = big ? INK : mine ? mix(INK, MUTED, 0.4) : mix(MUTED, this.bg, 0.35);
      const s = big ? 0.95 : 0.6, f = M.funcs.find(f => f[1] === pc);
      if (f) t.add(f[0], 25.6, y, 0, 0.6, SEA, { align: 1 });
      t.add(pc.toString(16).padStart(5, '0'), 0, y, 0, s * 0.8, big ? LIVE : c, { font: 0 });
      t.add(w.toString(16).padStart(8, '0'), big ? 4 : 3.6, y, 0, s * 0.8, c, { font: 0 });
      t.add(M.asm(pc, w), big ? 9.6 : 8.6, y, 0, s, c, { font: 0 });
      const st = inPipe.get(pc);
      if (st !== undefined && !big) t.add(STAGES[st][0], -0.6, y, 0, 0.55, LIVE, { align: 1 });
      if (big) t.add('Execute', -0.6, y, 0, 0.7, LIVE, { align: 1 });
    }
    // the word itself, bit by bit
    const w = M.word(this.focusPc), fields = splitFields(w, this.focusPc, M);
    let bit = 31;
    fields.forEach((f, fi) => {
      const col = FIELD[f.kind], x0 = (31 - bit) * 0.8;
      for (let k = 0; k < f.bits; k++, bit--) {
        const on = w >>> bit & 1, x = (31 - bit) * 0.8 + 0.4, h = on ? 0.55 : 0.12;
        b.add(x, -2.2, h / 2 - 0.1, 0.72, 1.05, h, on ? col : mix(col, [1, 1, 1], 0.78), { metal: 0.12 });
        t.add(on ? '1' : '0', x, -2.4, h - 0.09, 0.6, on ? [1, 1, 1] : col, { font: 0, align: 0.5 });
      }
      const x1 = (31 - bit) * 0.8, mid = (x0 + x1) / 2, low = f.bits < 6 ? (fi & 1) * 0.0 : 0;
      b.add(mid, -2.98 - low, 0, x1 - x0 - 0.12, 0.05, 0.05, col);
      t.add(f.name, mid, -3.55 - low, 0, 0.5, mix(col, INK, 0.25), { align: 0.5 });
      t.add(f.value, mid, -4.2 - low, 0, 0.5, INK, { align: 0.5 });
      if (/^source/.test(f.name)) { const v = operand(M, w >>> (f.kind === 'rs1' ? 15 : 20) & 31) | 0; t.add(`holds ${Math.abs(v) < 1e6 ? v : '0x' + (v >>> 0).toString(16)}`, mid, -4.82, 0, 0.44, MUTED, { align: 0.5 }); }
    });
    t.end(); b.end();
  }
  pipePcs() { const M = this.M, m = new Map(); if (M.reg('wb_valid')) m.set(M.reg('wb_pc'), 4); if (M.reg('mem_valid')) m.set(M.reg('mem_pc'), 3); if (M.reg('ex_valid')) m.set(M.reg('ex_pc'), 2); if (M.reg('id_valid')) m.set(M.reg('id_pc'), 1); m.set(M.reg('pc'), 0); return m; }

  // ---------------------------------------------------------------- 3 to 5: the chip
  buildChip() {
    const M = this.M, C = M.chip, W = C.width, H = C.height;
    const base = this.boxes(3, 1200), steel = hex('#14303d'), gold = hex('#c9a24b');
    base.begin();
    base.add(W / 2, -H / 2 + 0.6, -1, W + 10, H + 8, 1.9, hex('#0c2733'), { metal: 0.5 });
    for (let i = 0; i < 34; i++) { const x = -2 + i * (W + 4) / 33; base.add(x, 3.2, 0.05, 1.9, 1.9, 0.3, gold, { metal: 1 }); base.add(x, -H - 2, 0.05, 1.9, 1.9, 0.3, gold, { metal: 1 }); }
    for (const b of C.blocks) base.add(b.x + b.w / 2, -b.y - b.h / 2, -0.02, b.w + 0.5, b.h + 0.5, 0.08, mix(steel, TINT[b.name], 0.12), { metal: 0.2 });
    for (const b of C.blocks) for (let r = 0; r <= b.h; r++) if (base.n < 1190) base.add(b.x + b.w / 2, -b.y - r, 0.03, b.w, 0.1, 0.03, hex('#3d6f86'), { metal: 0.6 });
    base.end();
    this.faces = makeFaces(M.kinds);
    const cells = this.cellBoxes = this.boxes(3, M.cells.length, { faces: this.faces });
    cells.begin();
    for (const c of M.cells) {
      const k = M.kinds[c.kind], w = (k.cols + 1) * C.pitch;
      c.w = w;
      cells.add(c.x, c.y, 0.13, w - 0.03, 0.8, 0.18, k.ff ? hex('#8f7436') : hex('#2b4d5e'), { metal: 0.2, live: k.ff ? 0.42 : 0.4, net: c.out, face: c.kind });
    }
    cells.end();
    cells.mesh.renderOrder = 2;
    this.lids = this.boxes(3, 20); this.lids.mesh.renderOrder = 5;
    this.bus = this.boxes(3, 2600); this.bus.mesh.renderOrder = 4;
    this.wires = this.boxes(3, 4200); this.wires.mesh.renderOrder = 6; this.wires.mat.uniforms.explode = { value: 0 };
    this.trans = this.boxes(3, 9000); this.trans.mesh.renderOrder = 3;
    this.charge = this.boxes(3, 900); this.charge.mesh.renderOrder = 7;
    this.lidText = this.text(3, 900); this.lidText.mesh.renderOrder = 11;
    this.stageText = this.text(3, 500);
    this.cellText = this.text(3, 1600); this.cellText.mesh.renderOrder = 12;
    this.netData = new Uint8Array(NET_W * NET_W * 4);
    const t = this.netTex = new THREE.DataTexture(this.netData, NET_W, NET_W, THREE.RGBAFormat);
    t.minFilter = t.magFilter = THREE.NearestFilter;
    shared.nets.value = t;
    M.cells.forEach(c => { this.netData[4 * c.out + 2] = Math.round(c.level / C.depth * 255); });
    this.activity = C.blocks.map(() => 0);
    this.buildBuses();
  }
  buildBuses() {
    const M = this.M, C = M.chip, B = Object.fromEntries(C.blocks.map(b => [b.name, b])), bus = this.bus.begin(), Z = 1.0;
    const net = (n, i) => C.regs[n]?.[i] ?? M.netId.get(`${n}[${i}]`);
    const run = (nets, pts, pitch = 0.11) => nets.forEach((id, i) => {
      if (id === undefined || id < 2) return;
      const o = (i - (nets.length - 1) / 2) * pitch;
      for (let k = 0; k + 1 < pts.length; k++) {
        const [x0, y0] = pts[k], [x1, y1] = pts[k + 1], flat = Math.abs(y1 - y0) < 1e-6, sg = k % 2 ? 1 : 1;
        if (flat) bus.add((x0 + x1) / 2, y0 + o * sg, Z, Math.abs(x1 - x0) + pitch * nets.length * (k ? 1 : 0), pitch * 0.62, 0.08, SEA, { live: 0.92, net: id, metal: 0.3 });
        else bus.add(x0 + o * sg, (y0 + y1) / 2, Z + 0.12, pitch * 0.62, Math.abs(y1 - y0) + pitch * nets.length, 0.08, SEA, { live: 0.92, net: id, metal: 0.3 });
      }
    });
    const word = n => Array.from({ length: 32 }, (_, i) => net(n, i));
    const R = n => B[n].x + B[n].w, L = n => B[n].x, mid = n => -B[n].y - B[n].h / 2;
    const hop = (n, a, b, y) => run(word(n), [[R(a) - 0.6, y], [L(b) + 0.6, y]]);
    hop('u_fetch.pc', 'fetch', 'if_id', -10); hop('u_if_id.id_instr', 'if_id', 'decoder', mid('decoder'));
    hop('u_id_ex.imm', 'decoder', 'id_ex', -8); hop('u_id_ex.ex_a', 'id_ex', 'forward', mid('forward') + 1.4); hop('u_id_ex.ex_b', 'id_ex', 'forward', mid('forward') - 1.6);
    hop('u_ex_mem.mem_result', 'ex_mem', 'load_align', mid('load_align')); hop('u_mem_wb.data', 'load_align', 'mem_wb', mid('load_align'));
    const lane = -B.regfile.y + 2.6;
    run(word('u_mem_wb.wb_data'), [[B.mem_wb.x + 2, -B.mem_wb.h + 1], [B.mem_wb.x + 2, lane], [B.regfile.x + B.regfile.w * 0.62, lane], [B.regfile.x + B.regfile.w * 0.62, -B.regfile.y - 1]].slice(0, 3));
    run(word('u_id_ex.a'), [[B.id_ex.x + 2.4, -B.regfile.y - 0.6], [B.id_ex.x + 2.4, -B.id_ex.h + 0.4]]); run(word('u_id_ex.b'), [[B.id_ex.x + 6.4, -B.regfile.y - 0.6], [B.id_ex.x + 6.4, -B.id_ex.h + 0.4]]);
    const ay = mid('alu');
    run(word('u_alu.y'), [[R('alu') - 0.6, ay], [L('control') + 0.6, ay]]);
    run(word('u_alu.a'), [[B.forward.x + 6, -B.forward.h + 0.5], [B.forward.x + 6, -B.alu.y - 0.6]]); run(word('u_alu.b'), [[B.forward.x + 14, -B.forward.h + 0.5], [B.forward.x + 14, -B.alu.y - 0.6]]);
    run(C.ports.dmem_addr, [[R('control') - 0.6, -24], [L('ex_mem') + 0.6, -24]]);
    bus.end();
  }
  /// Copy the settled wires of this clock cycle (and the last) into the texture every box reads.
  readNets() {
    const M = this.M, C = M.chip;
    if (!M.gatesOn) return;
    const now = M.nets(), was = M.netsBefore(), D = this.netData;
    for (let i = 0; i < now.length; i++) { D[4 * i] = was[i] * 255; D[4 * i + 1] = now[i] * 255; }
    this.netTex.needsUpdate = true;
    const flips = C.blocks.map(() => 0);
    let total = 0;
    for (const c of M.cells) if (now[c.out] !== was[c.out]) { flips[c.block]++; total++; }
    this.flips = total;
    this.activity = flips.map((f, i) => Math.min(1, f / C.blocks[i].cells * 2.2));
    this.fresh = true;
  }
  drawLids(a) {
    const C = this.M.chip, b = this.lids.begin(), t = this.lidText.begin();
    C.blocks.forEach((k, i) => {
      const live = this.activity[i], on = this.hotBlock === k.name;
      b.add(k.x + k.w / 2, -k.y - k.h / 2, 0.85 + (on ? 0.5 : 0), k.w, k.h, 1.1, mix(TINT[k.name].map(v => v * (0.62 + 0.75 * live)), [1, 1, 1], on ? 0.22 : 0), { metal: 0.3, live: 0 });
      const name = BLOCKS[k.name][0].replace(' register', '').replace(' check', '').replace('Fetch to Decode', 'IF/ID').replace('Decode to Execute', 'ID/EX').replace('Execute to Memory', 'EX/MEM').replace('Memory to Write-back', 'MEM/WB');
      const one = this.progText.width(name, 1), tall = k.w < one * 1.9 && k.h > k.w;
      const s = Math.min(4.2, tall ? k.w * 0.92 / one : k.w * 0.86 / one, k.h * 0.5);
      if (tall && k.h > k.w) { const s2 = Math.min(2.5, k.w * 0.5, k.h * 0.88 / one); t.add(name, k.x + k.w / 2 + s2 * 0.35, -k.y - k.h / 2, 1.45 + (on ? 0.5 : 0), s2, PAPER, { align: 0.5, alpha: a, up: true }); }
      else t.add(name, k.x + k.w / 2, -k.y - k.h / 2 - s * 0.35, 1.45 + (on ? 0.5 : 0), Math.min(3.6, s), PAPER, { align: 0.5, alpha: a });
    });
    b.end(); t.end();
    this.lids.mat.uniforms.alpha.value = a * 0.8; this.lids.mesh.visible = a > 0.01;
  }
  drawStages(a) {
    const M = this.M, C = M.chip, t = this.stageText.begin();
    const st = [[1, 'pc'], [M.reg('id_valid'), 'id_pc'], [M.reg('ex_valid'), 'ex_pc'], [M.reg('mem_valid'), 'mem_pc'], [M.reg('wb_valid'), 'wb_pc']];
    const at = [-3, 24, 51, 78, 105];
    STAGES.forEach(([name], i) => {
      t.add(name, at[i], 13.4, 0, 3, i === 2 ? [1, 0.45, 0.7] : PAPER, { alpha: a });
      const pc = M.reg(st[i][1]);
      const [op, ...rest] = st[i][0] ? M.asm(pc).split(' ') : ['empty'], c = st[i][0] ? FOG : mix(FOG, this.bg, 0.5);
      t.add(op, at[i], 10, 0, 2.5, c, { font: 0, alpha: a }); t.add(rest.join(' ').slice(0, 17), at[i], 6.9, 0, 2.2, c, { font: 0, alpha: a });
    });
    t.end();
  }
  nearest(x, y, test) { let best = null, bd = 1e9; for (const c of this.M.cells) { const d = Math.max(0, Math.abs(c.x - x) - c.w / 2) ** 2 + (c.y - y) ** 2; if (d < bd && (!test || test(c))) { bd = d; best = c; } } return best; }
  defaultCell() { const n = this.M.netId; return this.M.driver.get(n.get('u_alu.y[2]')) || this.M.cells[0]; }
  selectCell(c, now) { this.focusCell = c; for (const i of [4, 5]) { this.want[i] = [c.x, c.y]; if (now) this.pan[i] = [c.x, c.y]; } }
  drawWires() {
    const M = this.M, v = this.view[3], R = Math.min(9, v.H * Math.max(1, this.aspect) * 0.62), w = this.wires.begin(), f = this.focusCell;
    const pin = (c, k) => { const n = M.kinds[c.kind].inputs.length; return [c.x + ((k + 0.7) / (n + 0.4) - 0.5) * c.w * 0.8, c.y - 0.24]; }, outp = c => [c.x + c.w * 0.32, c.y + 0.24];
    const near = M.cells.filter(c => Math.abs(c.x - v.c[0]) < R && Math.abs(c.y - v.c[1]) < R * 0.8);
    const done = new Set();
    const route = (d, c, k, bold) => {
      const id = d.out * 65536 + c.i * 4 + k; if (done.has(id)) return; done.add(id);
      const [x0, y0] = outp(d), [x1, y1] = pin(c, k), s = bold ? 0.05 : 0.018, z = bold ? 0.5 : 0.32, o = { live: bold ? 1 : 0.6, net: d.out, metal: 0.4 }, col = hex('#1d4a60');
      w.add(x0, (y0 + y1) / 2, z + 0.06, s, Math.abs(y1 - y0) + s, s * 0.8, col, o);
      w.add((x0 + x1) / 2, y1, z, Math.abs(x1 - x0) + s, s, s * 0.8, col, o);
      if (bold) { w.add(x0, y0, 0.36, s, s, 0.36, col, o); w.add(x1, y1, 0.36, s, s, 0.3, col, o); }
    };
    if (f) {
      M.kinds[f.kind].inputs.forEach((_, k) => { const d = M.driver.get(f.ins[k]); if (d) route(d, f, k, true); });
      for (const [c, k] of (M.sinks.get(f.out) || []).slice(0, 24)) route(f, c, k, true);
    }
    for (const c of near) M.kinds[c.kind].inputs.forEach((_, k) => { const d = M.driver.get(c.ins[k]); if (d && (M.sinks.get(d.out)?.length || 0) < 14) route(d, c, k, false); });
    if (f) for (const [dx, dy, sx, sy] of [[0, 0.46, 1, 0], [0, -0.46, 1, 0], [-0.5, 0, 0, 1], [0.5, 0, 0, 1]]) w.add(f.x + dx * (f.w + 0.04), f.y + dy, 0.24, sx ? f.w + 0.08 : 0.035, sy ? 0.95 : 0.035, 0.06, [1, 1, 1]);
    w.end();
  }

  // ---------------------------------------------------------------- every frame
  update(dt, now) {
    const k = 1 - Math.exp(-dt * 5.5), q = 1 - Math.exp(-dt * 9);
    if (this.insetGoal) { let far = 0; for (const s in this.insetGoal) { const e = this.insetGoal[s] - this.inset[s]; this.inset[s] += e * q; far += Math.abs(e); } if (far < 0.5) { this.inset = this.insetGoal; this.insetGoal = null; } this.free(); }
    this.d += (this.goal - this.d) * k;
    if (Math.abs(this.goal - this.d) < 0.0005) this.d = this.goal;
    this.pan.forEach((p, i) => { p[0] += (this.want[i][0] - p[0]) * q; p[1] += (this.want[i][1] - p[1]) * q; });
    this.sway[0] += (this.mouse[0] - this.sway[0]) * k * 0.6; this.sway[1] += (this.mouse[1] - this.sway[1]) * k * 0.6;
    this.roll += (0 - this.roll) * q;
    this.wide = (this.wide || 0) + ((this.focusCell?.w || 0) - (this.wide || 0)) * q; // room for wide cells
    if (!this.held) this.want[1][1] = -this.focusLine.line;
    this.want[1][0] = Math.min(24, this.height(1) * this.aspect / 2 - (this.aspect < 0.85 ? 1.6 : 6.4)) + (this.side || 0);
    this.want[2][0] = 11.4;
    this.place();
    const [a0, a1, a2, a3] = this.alpha;
    if (a0 > 0) { this.drawGame(); this.markPixel(); this.screenMat.uniforms.alpha.value = a0; for (const m of [this.gameBoxes, this.mark, this.gameText, this.gameLive, this.gameSoft, this.gameGlow]) m.mat.uniforms.alpha.value = a0; }
    if (a1 > 0) { this.drawProgram(); for (const m of [this.progText, this.progBoxes]) m.mat.uniforms.alpha.value = a1; }
    if (a2 > 0) { this.drawInstructions(); for (const m of [this.insText, this.insBoxes]) m.mat.uniforms.alpha.value = a2; }
    if (a3 > 0) this.drawChip(a3, dt);
    this.glow.render(this.d);
  }
  drawChip(a3) {
    const v = this.view[3], H = v.H, lid = smooth(34, 62, H) * a3, inside = smooth(4.5, 4.8, this.d);
    for (const m of [this.cellBoxes, this.bus, this.wires, this.trans, this.charge]) m.mat.uniforms.alpha.value = a3;
    this.cellBoxes.mat.uniforms.alpha.value = a3 * (1 - inside); this.cellBoxes.mesh.visible = lid < 0.98 && inside < 0.99;
    this.cellBoxes.mat.uniforms.faceMix.value = smooth(26, 13, H);
    this.bus.mat.uniforms.alpha.value = a3 * smooth(12, 22, H); this.bus.mesh.visible = H > 12;
    this.drawLids(lid); this.drawStages(a3 * smooth(40, 70, H));
    const key = `${this.focusCell?.i} ${Math.round(v.c[0] / H * 8)} ${Math.round(v.c[1] / H * 8)} ${Math.round(Math.log(H) * 6)}`;
    const wires = H < 24 && inside < 0.99;
    this.wires.mesh.visible = wires; this.wires.mat.uniforms.alpha.value = a3 * smooth(24, 14, H) * (1 - inside);
    if (wires && key !== this.wireKey) { this.wireKey = key; this.drawWires(); }
    this.trans.mesh.visible = this.charge.mesh.visible = this.cellText.mesh.visible = inside > 0.01;
    if (inside > 0.01) {
      if (key !== this.transKey || this.fresh) { this.transKey = key; this.movers = buildTransistors(this, v); this.fresh = false; }
      shared.explode.value = smooth(4.7, 5.1, this.d) * 0.06;
      this.trans.mat.uniforms.alpha.value = inside * a3; this.cellText.mat.uniforms.alpha.value = inside * a3;
      animateCharge(this.charge, this.movers, shared.phase.value, shared.explode.value);
    }
  }
}

const KEY = /\/\/.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:int|uint|unsigned|char|short|void|struct|enum|const|extern|if|else|while|for|do|return|break|continue|switch|case|default|sizeof|asm)\b|\b(?:0x[\da-fA-F_]+|\d[\d_]*)\b|#.*$/g;
export const tone = s => s.startsWith('//') || s[0] === '#' ? MUTED : s[0] === '"' || s[0] === "'" ? SAND : /^\d/.test(s) ? hex('#a5531c') : SEA;
export function* tokens(s) { let i = 0; for (const m of s.matchAll(KEY)) { if (m.index > i) yield [s.slice(i, m.index), null]; yield [m[0], tone(m[0])]; i = m.index + m[0].length; } if (i < s.length) yield [s.slice(i), null]; }
function* colour(s) { for (const [t, c] of tokens(s)) yield [t, c || INK]; }

const FIELD = { op: hex('#1d4a5f'), rd: hex('#b81d60'), rs1: hex('#1f7a6c'), rs2: hex('#2b62a8'), fn: hex('#8a5a14'), imm: hex('#5a4a9e') };
export function splitFields(w, pc, M) {
  const op = w & 127, r = k => ABI[w >>> k & 31], f = (kind, bits, name, value) => ({ kind, bits, name, value: String(value) });
  const rd = f('rd', 5, 'result', r(7)), rs1 = f('rs1', 5, 'source 1', r(15)), rs2 = f('rs2', 5, 'source 2', r(20)), f3 = f('fn', 3, 'kind', w >>> 12 & 7);
  const name = { 0x33: 'arithmetic', 0x13: 'with number', 0x03: 'load', 0x23: 'store', 0x63: 'branch', 0x6f: 'jump', 0x67: 'jump', 0x37: 'big number', 0x17: 'pc-relative', 0x73: 'system', 0x0f: 'fence' }[op] || 'not valid';
  const o = f('op', 7, 'operation', name);
  const s12 = w >> 20;
  switch (op) {
    case 0x33: return [f('fn', 7, 'variant', w >>> 25), rs2, rs1, f3, rd, o];
    case 0x23: return [f('imm', 7, 'offset, high', ((w >> 25 << 5) | (w >>> 7 & 31))), rs2, rs1, f3, f('imm', 5, 'offset, low', '(same)'), o];
    case 0x63: { const d = (w >> 31 << 12) | (w << 4 & 0x800) | (w >>> 20 & 0x7e0) | (w >>> 7 & 0x1e); return [f('imm', 7, 'distance, high', d), rs2, rs1, f3, f('imm', 5, 'distance, low', '(same)'), o]; }
    case 0x37: case 0x17: return [f('imm', 20, 'upper 20 bits of a number', '0x' + (w >>> 12).toString(16)), rd, o];
    case 0x6f: { const d = (w >> 31 << 20) | (w & 0xff000) | (w >>> 9 & 0x800) | (w >>> 20 & 0x7fe); return [f('imm', 20, 'distance to jump', d + ' bytes'), rd, o]; }
    default: return [f('imm', 12, 'number', s12), rs1, f3, rd, o];
  }
}
