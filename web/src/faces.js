// The symbol printed on top of each kind of cell, drawn once into one picture.
import * as THREE from 'three';
export function drawGate(g, name, S) {
  const L = (...p) => { g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); }, dot = (x, y) => { g.beginPath(); g.arc(x, y, 7, 0, 7); g.stroke(); };
  g.save(); g.scale(S / 256, S / 256); g.lineWidth = 8; g.lineJoin = 'miter'; g.strokeStyle = g.fillStyle = '#fff';
  const and = (x, y, h, w = h) => { g.beginPath(); g.moveTo(x + w / 2, y - h / 2); g.lineTo(x, y - h / 2); g.lineTo(x, y + h / 2); g.lineTo(x + w / 2, y + h / 2); g.arc(x + w / 2, y, h / 2, Math.PI / 2, -Math.PI / 2, true); g.stroke(); };
  const or = (x, y, h, w = h * 1.1) => { g.beginPath(); g.moveTo(x, y - h / 2); g.quadraticCurveTo(x + w * 0.65, y - h / 2, x + w, y); g.quadraticCurveTo(x + w * 0.65, y + h / 2, x, y + h / 2); g.quadraticCurveTo(x + w * 0.28, y, x, y - h / 2); g.stroke(); };
  const ins = (n, x, y, h, to = 0) => { for (let i = 0; i < n; i++) { const yy = y + (n === 1 ? 0 : (i / (n - 1) - 0.5) * h * 0.66); L([x - 34, yy], [x + to, yy]); } };
  const y = 100, m = name.match(/^(\D+)(\d*)$/), n = +(m[2] || 1);
  if (name === 'INV' || name === 'BUF') { ins(1, 74, y, 90); g.beginPath(); g.moveTo(74, y - 48); g.lineTo(166, y); g.lineTo(74, y + 48); g.closePath(); g.stroke(); if (name === 'INV') { dot(175, y); L([183, y], [226, y]); } else L([166, y], [226, y]); }
  else if (/^NAND/.test(name)) { ins(n, 66, y, 104); and(66, y, 104); dot(178, y); L([186, y], [226, y]); }
  else if (/^NOR/.test(name)) { ins(n, 62, y, 104, 14); or(62, y, 104); dot(185, y); L([193, y], [228, y]); }
  else if (/^X/.test(name)) { ins(2, 62, y, 104, 8); or(70, y, 104); g.beginPath(); g.moveTo(54, y - 52); g.quadraticCurveTo(84, y, 54, y + 52); g.stroke(); if (name === 'XNOR2') { dot(192, y); L([200, y], [232, y]); } else L([186, y], [230, y]); }
  else if (/^AOI|^OAI/.test(name)) {
    const a = name[0] === 'A', p = a ? and : or, q = a ? or : and, two = name.endsWith('22');
    p(48, y - 36, 50, 50); ins(2, 48, y - 36, 50, a ? 0 : 8); if (two) { p(48, y + 36, 50, 50); ins(2, 48, y + 36, 50, a ? 0 : 8); } else L([14, y + 26], [134, y + 26]);
    L([100, y - 36], [116, y - 36], [116, y - 20], [136, y - 20]); if (two) L([100, y + 36], [116, y + 36], [116, y + 20], [136, y + 20]);
    q(130, y, 72, 72); dot(a ? 217 : 210, y); L([a ? 224 : 217, y], [246, y]);
  } else if (name === 'MUX2') { L([90, y - 60], [160, y - 30], [160, y + 30], [90, y + 60], [90, y - 60]); L([46, y - 28], [90, y - 28]); L([46, y + 28], [90, y + 28]); L([160, y], [214, y]); L([125, y + 46], [125, y + 80]); }
  else { g.strokeRect(72, y - 58, 112, 116); L([38, y - 28], [72, y - 28]); L([184, y - 28], [220, y - 28]); L([72, y + 24], [94, y + 38], [72, y + 52]); if (name === 'DFFE') L([38, y + 8], [72, y + 8]); g.font = '600 34px "Archivo Variable"'; g.fillText('D', 84, y - 16); g.fillText('Q', 148, y - 16); if (name === 'DFFE') g.fillText('E', 84, y + 20); }
  g.font = '600 40px "Archivo Variable"'; g.textAlign = 'center'; g.fillText({ DFF: 'flip-flop', DFFE: 'flip-flop', INV: 'NOT', BUF: 'buffer', MUX2: 'choose' }[name] || name.replace(/(NAND|NOR|XOR|XNOR)\d/, '$1'), 128, 214);
  g.restore();
}
export function makeFaces(kinds) {
  const S = 256, cv = document.createElement('canvas'); cv.width = 8 * S; cv.height = 4 * S;
  const g = cv.getContext('2d');
  kinds.forEach((k, i) => { g.save(); g.translate((i % 8) * S, Math.floor(i / 8) * S); drawGate(g, k.name, S); g.restore(); });
  const t = new THREE.CanvasTexture(cv);
  t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8;
  return t;
}
