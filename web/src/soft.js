// Soft rectangles that lie flat: shadows under parts, and the light a screen throws on the desk.
import * as THREE from 'three';
export class Soft {
  constructor(max, additive = false) {
    this.max = max; this.n = 0;
    const q = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
    g.setIndex(q.index); g.setAttribute('position', q.attributes.position);
    const at = k => new THREE.InstancedBufferAttribute(new Float32Array(max * k), k);
    this.a = at(4); this.b = at(4); this.c = at(4);
    g.setAttribute('iA', this.a); g.setAttribute('iB', this.b); g.setAttribute('iC', this.c);
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { alpha: { value: 1 } },
      vertexShader: 'attribute vec4 iA, iB, iC; varying vec2 vP; varying vec4 vS, vC; void main() { vec2 h = iB.xy * 0.5 + iB.z; vP = position.xy * 2.0 * h; vS = iB; vC = iC; gl_Position = projectionMatrix * modelViewMatrix * vec4(iA.xy + vP, iA.z, 1.0); }',
      fragmentShader: 'uniform float alpha; varying vec2 vP; varying vec4 vS, vC; void main() { vec2 d = (abs(vP) - vS.xy * 0.5) / vS.z; vec2 e = 1.0 - smoothstep(-1.0, 1.0, d); float k = e.x * e.y; gl_FragColor = vec4(vC.rgb, vC.a * k * alpha); }' });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; g.instanceCount = 0;
  }
  begin() { this.n = 0; return this; }
  add(x, y, z, w, h, blur, rgb, a) { if (this.n >= this.max) return; const o = 4 * this.n++; this.a.array.set([x, y, z, 0], o); this.b.array.set([w, h, blur, 0], o); this.c.array.set([...rgb, a], o); }
  end() { for (const v of [this.a, this.b, this.c]) v.needsUpdate = true; this.mesh.geometry.instanceCount = this.n; }
}
