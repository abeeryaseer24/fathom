// Depth sets the light: a bright desk at the top, deep water at the bottom.
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
export const INK = hex('#13242e'), PAPER = hex('#f6fafb'), MUTED = hex('#5f7784'), LIVE = hex('#d6186b'), SEA = hex('#1f6f8b'), SAND = hex('#c08a2b'), PALE = hex('#dcebf1'), FOG = hex('#8fb0bf');
export const DEEP = [hex('#d9e4e8'), hex('#f3f7f8'), hex('#c4d8e1'), hex('#0e2a38'), hex('#0a202c'), hex('#071823')];
export const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const css = c => `rgb(${c.map(v => Math.round(v * 255)).join(' ')})`;
export { hex };
