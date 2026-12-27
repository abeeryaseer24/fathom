// Text in the 3D world: letters are stored as distance fields, so they stay sharp at any zoom.
import * as THREE from 'three';
const CELL = 64, UP = 3, FONT = 40, COLS = 16, FIRST = 32, COUNT = 95;
export const FONTS = [{ css: '500 {}px "Martian Mono Variable"', wdth: 75 }, { css: '600 {}px "Archivo Variable"' }];

function edt(f, w, h) {
  const N = Math.max(w, h), d = new Float64Array(N), v = new Int16Array(N), z = new Float64Array(N + 1), g = new Float64Array(N);
  const one = (off, step, n) => {
    for (let q = 0; q < n; q++) g[q] = f[off + q * step];
    let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20;
    for (let q = 1; q < n; q++) {
      let s;
      do { const r = v[k]; s = (g[q] - g[r] + q * q - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1);
      k++; v[k] = q; z[k] = s; z[k + 1] = 1e20;
    }
    k = 0;
    for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const r = v[k]; d[q] = g[r] + (q - r) * (q - r); }
    for (let q = 0; q < n; q++) f[off + q * step] = d[q];
  };
  for (let x = 0; x < w; x++) one(x, w, h);
  for (let y = 0; y < h; y++) one(y * w, 1, w);
}

export async function makeAtlas() {
  await Promise.all([document.fonts.load('500 40px "Martian Mono Variable"'), document.fonts.load('600 40px "Archivo Variable"')]);
  const rows = Math.ceil(COUNT * FONTS.length / COLS), W = COLS * CELL, H = rows * CELL, data = new Uint8Array(W * H);
  const S = CELL * UP, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const adv = [];
  const inside = new Float64Array(S * S), outside = new Float64Array(S * S);
  FONTS.forEach((f, fi) => {
    g.font = f.css.replace('{}', FONT * UP);
    if (f.wdth) g.fontStretch = 'condensed';
    adv.push([]);
    for (let i = 0; i < COUNT; i++) {
      const ch = String.fromCharCode(FIRST + i);
      adv[fi].push(g.measureText(ch).width / (FONT * UP));
      g.clearRect(0, 0, S, S);
      g.fillText(ch, 10 * UP, 44 * UP);
      const px = g.getImageData(0, 0, S, S).data;
      for (let k = 0; k < S * S; k++) { const on = px[4 * k + 3] > 127; inside[k] = on ? 1e10 : 0; outside[k] = on ? 0 : 1e10; }
      edt(inside, S, S); edt(outside, S, S);
      const slot = fi * COUNT + i, ox = (slot % COLS) * CELL, oy = Math.floor(slot / COLS) * CELL;
      for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
        const k = (y * UP + 1) * S + x * UP + 1;
        data[(oy + y) * W + ox + x] = Math.max(0, Math.min(255, 128 + (Math.sqrt(inside[k]) - Math.sqrt(outside[k])) / UP * 16));
      }
    }
  });
  const tex = new THREE.DataTexture(data, W, H, THREE.RedFormat);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return { tex, adv, rows };
}

export class TextBatch {
  constructor(atlas, max = 6000) {
    this.atlas = atlas; this.max = max; this.n = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); // x y z size
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); // r g b slot
    this.c = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2); // alpha, turned a quarter
    g.setAttribute('a', this.a); g.setAttribute('b', this.b); g.setAttribute('c', this.c);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { map: { value: atlas.tex }, alpha: { value: 1 } },
      vertexShader: `attribute vec4 a, b; attribute vec2 c; varying vec2 u; varying vec4 col; uniform float alpha;
        void main() { float s = b.w, C = ${COLS}.0, R = ${atlas.rows}.0;
          vec2 cell = vec2(mod(s, C), floor(s / C + 0.001));
          u = (cell + vec2(position.x, 1.0 - position.y)) / vec2(C, R);
          col = vec4(b.rgb, c.x * alpha);
          vec2 q = (position.xy * ${CELL}.0 - vec2(10.0, ${CELL - 44}.0)) / ${FONT}.0 * a.w;
          vec2 p = a.xy + (c.y > 0.5 ? vec2(-q.y, q.x) : q);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, a.z, 1.0); }`,
      fragmentShader: `uniform sampler2D map; varying vec2 u; varying vec4 col;
        void main() { float d = texture2D(map, u).r - 0.5; float w = max(fwidth(d) * 0.7, 0.004); float k = smoothstep(-w, w, d);
          if (k * col.a < 0.01) discard; gl_FragColor = vec4(col.rgb, k * col.a); }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }
  begin() { this.n = 0; return this; }
  width(s, size, font = 1) { let w = 0; const A = this.atlas.adv[font]; for (let i = 0; i < s.length; i++) w += A[s.charCodeAt(i) - FIRST] ?? 0.6; return w * size; }
  add(s, x, y, z, size, rgb, { font = 1, align = 0, alpha = 1, up = false } = {}) {
    const A = this.atlas.adv[font];
    if (align) { const w = this.width(s, size, font) * align; if (up) y -= w; else x -= w; }
    for (let i = 0; i < s.length && this.n < this.max; i++) {
      const k = s.charCodeAt(i) - FIRST;
      if (k > 0 && k < COUNT) {
        const n = this.n++;
        this.a.array.set([x, y, z, size], 4 * n);
        this.b.array.set([rgb[0], rgb[1], rgb[2], font * COUNT + k], 4 * n);
        this.c.array[2 * n] = alpha; this.c.array[2 * n + 1] = up ? 1 : 0;
      }
      if (up) y += (A[k] ?? 0.6) * size; else x += (A[k] ?? 0.6) * size;
    }
    return x;
  }
  end() {
    for (const [t, k] of [[this.a, 4], [this.b, 4], [this.c, 2]]) { t.clearUpdateRanges(); t.addUpdateRange(0, this.n * k); t.needsUpdate = true; }
    this.mesh.geometry.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
  }
}
