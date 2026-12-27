// Every solid thing in the world is a box from this one shader, lit by the same soft studio lights.
// A box can carry a wire's value: the one before this clock cycle and the one after, plus when the change arrives.
import * as THREE from 'three';
export const shared = { phase: { value: 1 }, nets: { value: null }, hi: { value: new THREE.Color(1, 0.24, 0.56) }, lo: { value: new THREE.Color(0.12, 0.3, 0.42) }, explode: { value: 0 }, time: { value: 0 } };
export const NET_W = 128;

export class Boxes {
  constructor(max, { depthWrite = true, faces = null } = {}) {
    this.max = max; this.n = 0;
    const box = new THREE.BoxGeometry(1, 1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(box.index); g.setAttribute('position', box.attributes.position); g.setAttribute('normal', box.attributes.normal);
    const at = k => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * k), k); return a; };
    this.pos = at(4); this.size = at(4); this.col = at(4); this.val = at(4);
    // pos: xyz + layer (lifted apart by `explode`); size: xyz + metal; col: rgb + how much the value colours it; val: before, after, arrival, net (+1, 0 = none)
    g.setAttribute('iPos', this.pos); g.setAttribute('iSize', this.size); g.setAttribute('iCol', this.col); g.setAttribute('iVal', this.val);
    if (faces) { this.face = at(1); g.setAttribute('iFace', this.face); }
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite, defines: faces ? { FACES: 1 } : {},
      uniforms: { ...shared, alpha: { value: 1 }, faces: { value: faces }, faceMix: { value: 0 }, glow: { value: 1 } },
      vertexShader: `attribute vec4 iPos, iSize, iCol, iVal; uniform sampler2D nets; uniform float phase, explode;
        #ifdef FACES
        attribute float iFace; varying float vFace;
        #endif
        varying vec3 vN, vP, vView, vSize; varying vec4 vCol; varying float vVal, vFlash, vMetal;
        void main() {
          vec3 v = iVal.xyz;
          if (iVal.w > 0.5) { float k = iVal.w - 1.0; v = texture2D(nets, (vec2(mod(k, ${NET_W}.0), floor(k / ${NET_W}.0)) + 0.5) / ${NET_W}.0).rgb; }
          float at = v.z * 0.8;
          float s = smoothstep(at, at + 0.04, phase);
          vVal = mix(v.x, v.y, s);
          vFlash = abs(v.x - v.y) * s * (1.0 - smoothstep(at + 0.04, at + 0.3, phase));
          vec3 p = iPos.xyz + position * iSize.xyz; p.z += iPos.w * explode;
          vP = position; vSize = iSize.xyz; vN = normal; vCol = iCol; vMetal = iSize.w;
          #ifdef FACES
          vFace = iFace;
          #endif
          vec4 w = modelMatrix * vec4(p, 1.0); vView = w.xyz - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform vec3 hi, lo; uniform float alpha, faceMix, glow; uniform sampler2D faces;
        #ifdef FACES
        varying float vFace;
        #endif
        varying vec3 vN, vP, vView, vSize; varying vec4 vCol; varying float vVal, vFlash, vMetal;
        float softbox(vec3 r) { // two long lamps overhead and a dim room
          float a = smoothstep(0.55, 0.9, r.z) * smoothstep(0.75, 0.1, abs(r.x + 0.25));
          float b = smoothstep(0.2, 0.5, r.z) * smoothstep(0.22, 0.0, abs(r.x - 0.62));
          return 0.16 + a * 0.75 + b * 0.8 + 0.12 * r.y; }
        void main() {
          vec3 n = normalize(vN), e = normalize(vView);
          vec3 base = mix(vCol.rgb, mix(lo, hi, vVal), vCol.a);
          float lit = 0.42 + 0.5 * max(dot(n, normalize(vec3(-0.35, 0.45, 0.82))), 0.0) + 0.12 * n.y;
          float env = softbox(reflect(e, n));
          float fres = pow(1.0 - max(dot(-e, n), 0.0), 4.0);
          vec3 c = base * lit * (1.0 - 0.45 * vMetal) + mix(vec3(0.6), base, vMetal) * env * (0.12 + 0.75 * vMetal + 0.35 * fres);
          // a thin bright bevel where faces meet
          vec3 edge = (0.5 - abs(vP)) * vSize; vec3 an = abs(n);
          float d = an.z > 0.5 ? min(edge.x, edge.y) : an.x > 0.5 ? min(edge.y, edge.z) : min(edge.x, edge.z);
          float w = fwidth(d) * 1.4 + 1e-6;
          c += (1.0 - smoothstep(0.0, w, d)) * smoothstep(w * 6.0, w * 14.0, min(vSize.x, vSize.y)) * (0.1 + 0.2 * base);
          #ifdef FACES
          if (n.z > 0.5 && faceMix > 0.0) {
            vec2 f = vP.xy + 0.5; float asp = vSize.x / vSize.y;
            vec2 q = vec2((f.x - 0.5) * asp + 0.5, f.y);
            if (asp < 1.0) q = vec2(f.x, (f.y - 0.5) / asp + 0.5);
            if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) {
              vec2 t = (vec2(mod(vFace, 8.0), floor(vFace / 8.0 + 0.001)) + vec2(q.x, 1.0 - q.y)) / vec2(8.0, 4.0);
              c = mix(c, vec3(1.0), texture2D(faces, t).a * faceMix * 0.92); } }
          #endif
          float on = vVal * vCol.a * glow;
          c += hi * on * 0.28 + (hi * 0.6 + 0.5) * vFlash * vCol.a * 0.7 * glow;
          gl_FragColor = vec4(c, alpha); }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    g.instanceCount = 0;
  }
  begin() { this.n = 0; return this; }
  add(x, y, z, sx, sy, sz, rgb, { metal = 0, live = 0, was = 0, now = 0, arrive = 0, net = -1, layer = 0, face = 0 } = {}) {
    if (this.n >= this.max) return -1;
    const i = this.n++, o = 4 * i;
    const P = this.pos.array, S = this.size.array, C = this.col.array, V = this.val.array;
    P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = layer;
    S[o] = sx; S[o + 1] = sy; S[o + 2] = sz; S[o + 3] = metal;
    C[o] = rgb[0]; C[o + 1] = rgb[1]; C[o + 2] = rgb[2]; C[o + 3] = live;
    V[o] = was; V[o + 1] = now; V[o + 2] = arrive; V[o + 3] = net + 1;
    if (this.face) this.face.array[i] = face;
    return i;
  }
  end() {
    for (const a of [this.pos, this.size, this.col, this.val]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4); a.needsUpdate = true; }
    if (this.face) this.face.needsUpdate = true;
    this.mesh.geometry.instanceCount = this.n;
    return this;
  }
}
