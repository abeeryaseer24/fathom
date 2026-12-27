// Lit wires glow in the dark levels. The bright parts are blurred at a quarter of the size, so it stays cheap.
import * as THREE from 'three';
import { smooth } from './theme.js';
const quad = 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export class Glow {
  constructor(r, scene, cam) {
    Object.assign(this, { r, scene, cam, on: true });
    this.full = new THREE.WebGLRenderTarget(4, 4, { samples: 4 });
    this.a = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false })); this.b = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }));
    const pass = (uniforms, frag) => new THREE.ShaderMaterial({ uniforms, vertexShader: quad, fragmentShader: frag, depthTest: false, depthWrite: false });
    this.pick = pass({ map: { value: null } }, 'uniform sampler2D map; varying vec2 u; void main() { vec3 c = texture2D(map, u).rgb; float m = max(c.r, max(c.g, c.b)), s = m - min(c.r, min(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(0.62, 0.95, m) * smoothstep(0.25, 0.6, s), 1.0); }');
    this.blur = pass({ map: { value: null }, step: { value: new THREE.Vector2() } }, 'uniform sampler2D map; uniform vec2 step; varying vec2 u; void main() { vec3 c = texture2D(map, u).rgb * 0.227; c += (texture2D(map, u + step * 1.385).rgb + texture2D(map, u - step * 1.385).rgb) * 0.316; c += (texture2D(map, u + step * 3.231).rgb + texture2D(map, u - step * 3.231).rgb) * 0.0703; gl_FragColor = vec4(c, 1.0); }');
    this.join = pass({ map: { value: null }, near: { value: null }, wide: { value: null }, k: { value: 0 } }, 'uniform sampler2D map, near, wide; uniform float k; varying vec2 u; void main() { vec3 c = texture2D(map, u).rgb, g = texture2D(near, u).rgb * 0.55 + texture2D(wide, u).rgb * 0.8; vec2 v = u - 0.5; c *= 1.0 - 0.35 * k * dot(v, v); gl_FragColor = vec4(1.0 - (1.0 - c) * (1.0 - g * k), 1.0); }');
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.pick); this.mesh.frustumCulled = false; this.flat = new THREE.Scene(); this.flat.add(this.mesh); this.eye = new THREE.Camera();
  }
  size(w, h, ratio) {
    const W = Math.round(w * ratio), H = Math.round(h * ratio); this.full.setSize(W, H);
    for (const t of this.a) t.setSize(W >> 2, H >> 2); for (const t of this.b) t.setSize(W >> 4, H >> 4);
  }
  go(mat, to) { this.mesh.material = mat; this.r.setRenderTarget(to); this.r.render(this.flat, this.eye); }
  soften(from, pair, spread) {
    const { width: w, height: h } = pair[0]; let src = from;
    for (let i = 0; i < 4; i++) { const k = spread * (1 + (i >> 1)); this.blur.uniforms.map.value = src.texture; this.blur.uniforms.step.value.set(i % 2 ? 0 : k / w, i % 2 ? k / h : 0); const to = src === pair[0] ? pair[1] : pair[0]; this.go(this.blur, to); src = to; }
    return src;
  }
  render(d) {
    const k = this.on ? smooth(2.35, 2.75, d) : 0;
    if (k < 0.01) { this.r.setRenderTarget(null); this.r.render(this.scene, this.cam); return; }
    this.r.setRenderTarget(this.full); this.r.render(this.scene, this.cam);
    this.pick.uniforms.map.value = this.full.texture; this.go(this.pick, this.a[1]);
    const near = this.soften(this.a[1], this.a, 1), wide = this.soften(near, this.b, 1.2), u = this.join.uniforms;
    u.map.value = this.full.texture; u.near.value = near.texture; u.wide.value = wide.texture; u.k.value = k; this.go(this.join, null);
  }
}
