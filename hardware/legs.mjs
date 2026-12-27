// Chooses FPGA legs: every signal may use almost any leg, so find the choice with short wires that cross little.
// node hardware/legs.mjs geometry.txt   (writes pinmap.json)
import { readFileSync, writeFileSync } from 'node:fs';
import { PINS, SIGNALS, LEGS } from './pins.mjs';
const pads = readFileSync(process.argv[2], 'utf8').split('\n').filter(l => l[0] === 'P').map(l => l.split(' ')).map(a => ({ id: a[1], net: a[2], x: +a[6], y: +a[7] }));
const leg = new Map(pads.filter(p => p.id.startsWith('U1.')).map(p => [+p.id.slice(3), p])), cx = 86.05, cy = 37.05;
const goal = SIGNALS.map(s => pads.filter(p => p.net === s && !p.id.startsWith('U1.')).sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy)));
const slot = LEGS.map(n => leg.get(n)), N = slot.length, S = SIGNALS.length;
// step a little away from the leg first, because the wire has to leave outwards
const out = slot.map(p => { const dx = p.x - cx, dy = p.y - cy; return Math.abs(dx) > Math.abs(dy) ? { x: p.x + Math.sign(dx) * 3, y: p.y } : { x: p.x, y: p.y + Math.sign(dy) * 3 }; });
const len = goal.map(g => out.map(o => Math.min(...g.map(p => Math.abs(p.x - o.x) + Math.abs(p.y - o.y))))), near = goal.map(g => out.map(o => g.reduce((a, p) => Math.abs(p.x - o.x) + Math.abs(p.y - o.y) < Math.abs(a.x - o.x) + Math.abs(a.y - o.y) ? p : a)));
let seed = 7; const rnd = () => (seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0, (seed >>> 0) / 2 ** 32);
const ccw = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x), cross = (a, b, c, d) => ccw(a, b, c) * ccw(a, b, d) < 0 && ccw(c, d, a) * ccw(c, d, b) < 0;
const at = Array(N).fill(-1); SIGNALS.forEach((s, i) => { at[i] = i; });
const cost = (k, s) => { if (s < 0) return 0; let c = len[s][k]; for (let j = 0; j < N; j++) if (j !== k && at[j] >= 0 && at[j] !== s && cross(out[k], near[s][k], out[j], near[at[j]][j])) c += 5; return c; };
const total = () => at.reduce((a, s, k) => a + (s < 0 ? 0 : len[s][k]), 0), xs = () => { let n = 0; for (let i = 0; i < N; i++) for (let j = 0; j < i; j++) if (at[i] >= 0 && at[j] >= 0 && cross(out[i], near[at[i]][i], out[j], near[at[j]][j])) n++; return n; };
console.log('before', total().toFixed(0), 'mm,', xs(), 'crossings');
const STEPS = 3e6; for (let t = 0; t < STEPS; t++) { const T = 25 * Math.pow(0.004, t / STEPS), i = rnd() * N | 0, j = rnd() * N | 0; if (i === j || (at[i] < 0 && at[j] < 0)) continue; const a = cost(i, at[i]) + cost(j, at[j]); [at[i], at[j]] = [at[j], at[i]]; const b = cost(i, at[i]) + cost(j, at[j]); if (b > a && rnd() > Math.exp((a - b) / T)) [at[i], at[j]] = [at[j], at[i]]; }
console.log('after ', total().toFixed(0), 'mm,', xs(), 'crossings');
const map = {}; at.forEach((s, k) => { if (s >= 0) map[SIGNALS[s]] = LEGS[k]; });
writeFileSync('hardware/pinmap.json', '{\n' + SIGNALS.map(s => `  "${s}": ${map[s]}`).join(',\n') + '\n}\n');
