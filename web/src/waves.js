// Voltage curves inside the chosen gate over its last change, from the transistor equations.
import { gateName } from './explain.js';
const N = 160, INK = '#13242e', COL = ['#1f6f8b', '#a5531c', '#5a4a9e', '#4c7f3f', '#7b8a92'];
export function drawWaves(app, W, M, box) {
  const c = W.focusCell, k = M.kinds[c.kind], cv = box.querySelector('canvas');
  if (!app.wave) {
    const w = M.cellWaves(c.i, N), still = !k.inputs.some(n => Math.abs(w.v[n] - w.v[(N - 1) * w.nodes + n]) > 0.5) && !k.ff;
    if (still && app.held?.i === c.i) app.wave = app.held; else { app.wave = { ...w, i: c.i, still }; if (!still) app.held = app.wave; }
    box.querySelector('h2').textContent = `Voltages in the ${gateName(k)}`;
    box.querySelector('p').textContent = still && app.wave.still ? 'Nothing changed at this gate in this clock. Step the clock until an input flips.' : (still ? 'The last time an input flipped. ' : '') + 'Input edges take 40 ps. Typical 180 nm transistor values, not a real factory process.';
  }
  const r = Math.min(2, devicePixelRatio), w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); }
  const g = cv.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h);
  const L = 34, R = 50, y = v => h - 22 - v / 1.8 * (h - 36), x = i => L + i / (N - 1) * (w - L - R);
  g.font = '12px "Archivo Variable"'; g.lineWidth = 1; g.strokeStyle = '#c6d5dc'; g.fillStyle = '#4f6673';
  for (const v of [0, 0.9, 1.8]) { g.beginPath(); g.moveTo(L, y(v)); g.lineTo(w - R, y(v)); g.stroke(); g.fillText(v.toFixed(1) + ' V', 2, y(v) + 4); }
  const show = [...k.inputs, k.output], shown = Math.max(2, Math.round(N * Math.min(1, app.phase >= 1 ? 1 : app.phase))), ends = [];
  show.forEach((n, j) => {
    const out = n === k.output; g.strokeStyle = g.fillStyle = out ? '#c2125e' : COL[j % COL.length]; g.lineWidth = out ? 2.5 : 1.75; g.beginPath();
    for (let i = 0; i < shown; i++) { const v = app.wave.v[i * app.wave.nodes + n]; i ? g.lineTo(x(i), y(v)) : g.moveTo(x(i), y(v)); } g.stroke();
    ends.push([y(app.wave.v[(shown - 1) * app.wave.nodes + n]), k.nodes[n] + (out ? ' (out)' : ''), g.fillStyle]);
  });
  ends.sort((a, b) => a[0] - b[0]); let low = -99; for (const [i, e] of ends.entries()) { low = Math.max(Math.min(e[0] + 4, h - 6 - 13 * (ends.length - 1 - i)), low + 13); g.fillStyle = e[2]; g.fillText(e[1], w - R + 6, low); }
  g.fillStyle = '#4f6673'; g.fillText('time', L, h - 5);
}
